import { loadConfig } from "../config.js";
import { createNodeDb } from "./node.js";
import { runMigrationsOnDb } from "./migrate.js";

async function main() {
  const config = loadConfig();
  const { client, db } = createNodeDb(config.DATABASE_URL);
  try {
    await runMigrationsOnDb(db);
    console.log(`Database migrations applied successfully (${config.DATABASE_URL}).`);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
