import { inArray, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

/** `inArray` that is safe when the id list is empty (matches no rows). */
export function inIds(column: SQLiteColumn, ids: readonly string[]): SQL {
  if (ids.length === 0) return sql`0`;
  return inArray(column, [...ids]);
}
