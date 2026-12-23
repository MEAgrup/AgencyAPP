/**
 * The two SQL halves of a keyset page (`page` in @cdps/core): the column the
 * next cursor is minted from, and the predicate that resumes after it. Every
 * paged read goes through here, because writing either half by hand loses the
 * microseconds silently:
 *
 *   - reading `created_at` as a JS Date truncates it to milliseconds;
 *   - binding into a timestamptz parameter does too, even from a string:
 *     postgres.js serializes it through `new Date(x).toISOString()`. Hence
 *     `::text::timestamptz`, which makes the parameter text and lets Postgres parse it.
 *
 * `created_at` itself stays bare in the comparison and in ORDER BY, so the
 * `(created_at desc, id desc)` indexes keep serving the read. That is why this is
 * not `date_trunc('milliseconds', created_at)`: it would need an expression index per table.
 *
 * `alias` is the table alias or name the read uses; it is escaped as an identifier.
 */
import type { page } from '@cdps/core';
import type { Queryable } from '@cdps/db';

/** `<alias>.created_at` as microsecond UTC text, named `cursor_at` for `page.paginate`. */
export function cursorAt(sql: Queryable, alias: string) {
  return sql`to_char(${sql(`${alias}.created_at`)} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at`;
}

/** Rows strictly after the cursor, in `created_at desc, id desc` order (or ascending with `asc`). */
export function after(sql: Queryable, alias: string, b: page.SqlBounds, asc = false) {
  const row = sql`(${sql(`${alias}.created_at`)}, ${sql(`${alias}.id`)})`;
  const position = sql`(${b.at}::text::timestamptz, ${b.id})`;
  return asc ? sql`${row} > ${position}` : sql`${row} < ${position}`;
}
