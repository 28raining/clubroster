import { sql } from "drizzle-orm";
import type { Database } from "./index.js";
import { SCHEMA_STATEMENTS } from "./schema-sql.js";

export async function runMigrationsOnDb(db: Database): Promise<void> {
  await db.run(sql.raw("PRAGMA foreign_keys = ON"));
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.run(sql.raw(stmt));
  }
}
