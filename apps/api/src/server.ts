import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { buildApp } from "./app.js";

async function main() {
  const config = loadConfig();
  await runMigrations(config.DATABASE_URL);
  const { app, queue, close } = await buildApp(config);
  await queue.start();

  const shutdown = async () => {
    console.log("Shutting down ClubRoster API...");
    await close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ host: config.HOST, port: config.PORT });
  console.log(`ClubRoster API listening on http://${config.HOST}:${config.PORT}`);
  console.log(`OpenAPI docs available at ${config.APP_URL}/api/docs`);
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
