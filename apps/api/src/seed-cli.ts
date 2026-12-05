import { loadConfig } from "./config.js";
import { createNodeDb } from "./db/node.js";
import { seedDemoClubOnDb } from "./seed.js";

async function main() {
  const config = loadConfig();
  const { client, db } = createNodeDb(config.DATABASE_URL);
  try {
    await seedDemoClubOnDb(db);
    console.log("Seeded The Demo Club data successfully.");
    console.log("Demo accounts:");
    console.log("  Admin:  admin@thedemoclub.org");
    console.log("  Coach:  coach@thedemoclub.org");
    console.log("  Member: maya.chen@example.com");
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
