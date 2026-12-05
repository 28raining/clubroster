import { drizzle } from "drizzle-orm/d1";
import type { D1Database } from "@cloudflare/workers-types";
import * as schema from "./schema.js";
import type { Database } from "./index.js";

export function createD1Db(binding: D1Database): Database {
  return drizzle(binding, { schema }) as unknown as Database;
}
