import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema.js";
import type { Database } from "./index.js";

export function normalizeSqliteUrl(databaseUrl: string): string {
  const trimmed = databaseUrl.trim();
  if (
    trimmed === ":memory:" ||
    trimmed.startsWith("file:") ||
    trimmed.startsWith("libsql:") ||
    trimmed.startsWith("https:") ||
    trimmed.startsWith("http:")
  ) {
    return trimmed;
  }
  return `file:${trimmed}`;
}

export function createNodeDb(databaseUrl: string): { client: Client; db: Database } {
  const url = normalizeSqliteUrl(databaseUrl);
  if (url.startsWith("file:")) {
    const filePath = url.slice("file:".length);
    if (filePath && filePath !== ":memory:") {
      const dir = path.dirname(path.resolve(process.cwd(), filePath));
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  const client = createClient({ url });
  const db = drizzle(client, { schema }) as unknown as Database;
  return { client, db };
}
