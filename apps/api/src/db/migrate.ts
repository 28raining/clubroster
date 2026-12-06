import { sql } from "drizzle-orm";
import type { Database } from "./index.js";
import { IDEMPOTENT_ALTER_STATEMENTS, SCHEMA_STATEMENTS } from "./schema-sql.js";

export async function runMigrationsOnDb(db: Database): Promise<void> {
  await db.run(sql.raw("PRAGMA foreign_keys = ON"));
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.run(sql.raw(stmt));
  }
  for (const stmt of IDEMPOTENT_ALTER_STATEMENTS) {
    try {
      await db.run(sql.raw(stmt));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/duplicate column name/i.test(msg)) {
        throw err;
      }
    }
  }
}
