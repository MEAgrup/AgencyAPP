/**
 * Keyset ("cursor") pagination over the house list ordering `created_at desc,
 * id desc` (P2 §6, docs/backlog/REVISI_CDPS_SALES_CREATIVE_PERFORMA.md).
 *
 * Why keyset and not OFFSET: the six list reads this serves are the ones the
 * perf diagnosis found unbounded, and they are all ordered `created_at desc,
 * id desc` — the exact composite indexes P1 added. OFFSET makes the database
 * walk and discard every skipped row, so page 50 costs 50 pages of work; a
 * keyset predicate seeks straight into the index and costs the same on page 50
 * as on page 1. It is also stable under concurrent inserts: a lead registered
 * while the user is on page 3 cannot shift page 4 and duplicate a row, because
 * the cursor names a POSITION in the ordering, not a count of rows skipped.
 *
 * The SQL side is one row-value comparison, which matches the index directly:
 *
 *     and (created_at, id) < (${at}::text::timestamptz, ${id})   -- desc, desc
 *
 * Never write that by hand: `packages/domain/src/keyset.ts` builds both halves
 * (the predicate, and the `cursor_at` column the next cursor is minted from).
 *
 * MICROSECONDS. The position travels as TEXT, never as a JS `Date`. Postgres
 * stores `created_at` to the microsecond, a `Date` holds only milliseconds, and
 * a truncated position sits slightly BEFORE the row it names: descending, every
 * remaining row of that same millisecond was silently skipped; ascending, the
 * boundary row was served again. Rows written by one transaction share `now()`
 * exactly (a bulk lead import), so a page boundary inside one lost all the rest.
 *
 * (Postgres compares row values lexicographically, so this is exactly "strictly
 * after the cursor row in `created_at desc, id desc` order". Both columns are
 * NOT NULL on every table this serves — a NULL either side would make the
 * comparison NULL, i.e. silently drop rows, so a new caller must check that.)
 *
 * The cursor is OPAQUE on the wire (base64url of the two key parts). That is
 * deliberate: the sort key stays an implementation detail, so it can change
 * later without breaking a stored/bookmarked cursor's shape. It carries no
 * secret and needs no signature — a tampered cursor can only start the page at
 * a different position, and RLS still decides which rows exist for the actor.
 *
 * ZERO new BI strings (same discipline as the C-tickets): a malformed cursor or
 * limit is a malformed request parameter, which is exactly what the house
 * default `bi.INCOMPLETE_DATA` already says.
 */

import * as bi from './bi';

/** Rows per page when the caller does not ask for a specific size. */
export const DEFAULT_LIMIT = 100;

/**
 * Hard ceiling on one page. A caller asking for more is clamped, not refused —
 * the point is to bound the query, and refusing would only push the caller into
 * retrying with a smaller number. Anything genuinely bulk (the Leads CSV
 * export) has its own explicit cap and does not page.
 */
export const MAX_LIMIT = 500;

/** PageCursorError — a cursor the server did not mint (400 via http.ts's name table). */
export class PageCursorError extends Error {
  constructor(message = bi.INCOMPLETE_DATA) {
    super(message);
    this.name = 'PageCursorError';
  }
}

/** The decoded position of the last row of the previous page. */
export interface Cursor {
  /** `created_at` as UTC text to the microsecond (`2026-09-04T03:15:00.123456Z`). Not a Date: see the header. */
  at: string;
  id: string;
}

/** The two columns every keyset read must select for `paginate` to mint a cursor. */
export interface CursorRow {
  id: string;
  /** Selected by `keyset.cursorAt` (packages/domain). */
  cursor_at: string;
}

/** One page request: an already-clamped size and an optional position to resume from. */
export interface PageRequest {
  limit: number;
  cursor: Cursor | null;
}

/** One page of results plus the cursor that fetches the next one (null = last page). */
export interface Page<T> {
  rows: T[];
  nextCursor: string | null;
}

/**
 * clampLimit turns a raw `?limit=` parameter into a usable page size. Anything
 * absent, unparseable, zero or negative falls back to DEFAULT_LIMIT rather than
 * throwing — a junk limit is not worth failing a read over, and an unbounded
 * read is the very thing this module exists to prevent. Values above MAX_LIMIT
 * are clamped down.
 */
export function clampLimit(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined || raw === '') {
    return DEFAULT_LIMIT;
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    return DEFAULT_LIMIT;
  }
  return Math.min(n, MAX_LIMIT);
}

const CURSOR_SEP = '|';

/** What this server mints: exactly six fractional digits. */
const AT_MICROS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
/** What it minted before the microsecond fix (`Date.toISOString()`): three. */
const AT_LEGACY_MILLIS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * encodeCursor mints the opaque cursor naming one row's position in the
 * ordering. A position that is not microsecond text is a bug in the query that
 * produced it (missing `cursor_at`), so it throws here rather than handing the
 * client a cursor that skips rows.
 */
export function encodeCursor(at: string, id: string): string {
  if (!AT_MICROS.test(at)) {
    throw new Error(`page.encodeCursor: cursor position must be microsecond UTC text, got ${String(at)}`);
  }
  return Buffer.from(`${at}${CURSOR_SEP}${id}`, 'utf8').toString('base64url');
}

/**
 * parseAt validates a timestamp taken from a cursor and returns it as
 * microsecond text, or null. Postgres parses this text, so anything it would
 * reject (30 February, year 0000) must be caught here: a 400, not a 500.
 *
 * A LEGACY millisecond position is still accepted, because clients hold cursors
 * minted before the fix. Its missing digits are unknowable, so it is read as
 * the exact millisecond, which is what it always meant: that one page keeps the
 * old boundary behaviour, and the cursor it returns is already precise.
 */
function parseAt(raw: string): string | null {
  const micros = AT_MICROS.test(raw) ? raw : AT_LEGACY_MILLIS.test(raw) ? `${raw.slice(0, 23)}000Z` : null;
  if (micros === null || micros.startsWith('0000')) {
    return null;
  }
  const millis = `${micros.slice(0, 23)}Z`;
  const d = new Date(millis);
  // Round-trip, because Date may roll an impossible date over instead of refusing it.
  return !Number.isNaN(d.getTime()) && d.toISOString() === millis ? micros : null;
}

/**
 * decodeCursor parses a cursor this server minted. Every malformed shape —
 * bad base64, missing separator, unparseable timestamp, empty id — throws
 * PageCursorError rather than silently returning "start from the beginning",
 * which would quietly serve page 1 forever while the user clicks "next".
 */
export function decodeCursor(raw: string): Cursor {
  let decoded: string;
  try {
    decoded = Buffer.from(raw, 'base64url').toString('utf8');
  } catch {
    throw new PageCursorError();
  }
  const sep = decoded.indexOf(CURSOR_SEP);
  if (sep <= 0) {
    throw new PageCursorError();
  }
  // The id itself never contains the separator (house IDs are
  // PREFIX-YYYYMM-NNNN), so splitting on the FIRST separator is unambiguous
  // even though an ISO timestamp contains none either.
  const at = parseAt(decoded.slice(0, sep));
  const id = decoded.slice(sep + 1);
  if (id === '' || at === null) {
    throw new PageCursorError();
  }
  return { at, id };
}

/** parseRequest builds a PageRequest from the raw query parameters of a route. */
export function parseRequest(limitRaw: string | null | undefined, cursorRaw: string | null | undefined): PageRequest {
  return {
    limit: clampLimit(limitRaw),
    cursor: cursorRaw === null || cursorRaw === undefined || cursorRaw === '' ? null : decodeCursor(cursorRaw),
  };
}

/**
 * fromOverfetch turns a `limit + 1` result set into one page. Asking for one
 * row more than the page size is how "is there a next page?" is answered
 * without a second COUNT query over the whole table: if the extra row came
 * back, there is more, and the extra row is dropped from the page.
 *
 * The cursor is read off the RAW row, before `toRow` maps it: the domain shape
 * carries `createdAt` as a Date, which has already lost the microseconds.
 */
export function fromOverfetch<R extends CursorRow, T>(
  fetched: readonly R[],
  limit: number,
  toRow: (row: R) => T,
): Page<T> {
  const hasMore = fetched.length > limit;
  const kept = hasMore ? fetched.slice(0, limit) : fetched;
  const rows = kept.map((r) => toRow(r));
  if (!hasMore || kept.length === 0) {
    return { rows, nextCursor: null };
  }
  const last = kept[kept.length - 1];
  return { rows, nextCursor: encodeCursor(last.cursor_at, last.id) };
}

/** overfetch is the row count to ask the database for, given a page size. */
export function overfetch(limit: number): number {
  return limit + 1;
}

/**
 * The "no cursor" position: a timestamp later than any row can carry, so the
 * row comparison `(created_at, id) < (at, id)` is simply TRUE for every real
 * row and the same fixed SQL serves both the first page and a resumed one.
 * `NO_CURSOR_AT_ASC` is its far-past twin for an ascending read (`>`).
 *
 * A sentinel rather than a NULL bind on purpose — postgres.js cannot infer a
 * bind's type in an `IS NULL`-only context (the same reason `salesperf.gather`
 * uses `''` sentinels). It has the same shape as a real position, so it needs no
 * branch. Postgres timestamptz reaches 294276 AD, so year 9999 is comfortably
 * representable and comfortably unreachable.
 */
export const NO_CURSOR_AT = '9999-12-31T23:59:59.999999Z';
export const NO_CURSOR_AT_ASC = '0001-01-01T00:00:00.000000Z';

/**
 * The id half of the "no cursor" position. Only ever compared when
 * `created_at` ties with NO_CURSOR_AT exactly — which no real row does — so its
 * value is irrelevant; '' is the house's empty sentinel.
 */
export const NO_CURSOR_ID = '';

/** The three values a keyset query binds: where to resume, and how many rows to ask for. */
export interface SqlBounds {
  /** Position text; bound by `keyset.after` (packages/domain), never directly. */
  at: string;
  id: string;
  /** Bind into `limit ${limit}::bigint`. NULL means unbounded (`LIMIT NULL` = no limit). */
  limit: number | null;
}

/**
 * sqlBounds turns an optional PageRequest into the binds a keyset query needs.
 * An ABSENT request means "unbounded" — every row, no cursor — which is what
 * the internal (non-request-path) callers want: a dashboard aggregating over
 * every campaign must not silently see only the first page. Only callers that
 * pass a request get bounded. `asc` picks the sentinel for an ascending read.
 */
export function sqlBounds(req: PageRequest | null | undefined, asc = false): SqlBounds {
  const start = asc ? NO_CURSOR_AT_ASC : NO_CURSOR_AT;
  if (req === null || req === undefined) {
    return { at: start, id: NO_CURSOR_ID, limit: null };
  }
  return {
    at: req.cursor?.at ?? start,
    id: req.cursor?.id ?? NO_CURSOR_ID,
    limit: overfetch(req.limit),
  };
}

/**
 * paginate finishes a keyset read: hand it the fetched rows (already
 * over-fetched via `sqlBounds().limit`) plus the row mapper, and it returns the page. With no
 * request it returns everything and no cursor — there is no "next page" when
 * the caller already has every row.
 */
export function paginate<R extends CursorRow, T>(
  fetched: readonly R[],
  req: PageRequest | null | undefined,
  toRow: (row: R) => T,
): Page<T> {
  if (req === null || req === undefined) {
    return { rows: fetched.map((r) => toRow(r)), nextCursor: null };
  }
  return fromOverfetch(fetched, req.limit, toRow);
}
