import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const rootDir = process.cwd();
const pkgDir = path.join(rootDir, "packages", "clubroster");
const distDir = path.join(pkgDir, "dist");
const assetsDir = path.join(pkgDir, "assets");
const migrationsDir = path.join(pkgDir, "migrations");
const templatesDir = path.join(pkgDir, "templates");

fs.rmSync(distDir, { recursive: true, force: true });
fs.rmSync(assetsDir, { recursive: true, force: true });
fs.rmSync(migrationsDir, { recursive: true, force: true });
fs.rmSync(templatesDir, { recursive: true, force: true });

fs.mkdirSync(distDir, { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(migrationsDir, { recursive: true });
fs.mkdirSync(templatesDir, { recursive: true });

// 1. Bundle Cloudflare Worker entrypoint into a self-contained ESM file
const esbuildRes = spawnSync(
  "pnpm",
  [
    "--filter",
    "@clubroster/sdk",
    "exec",
    "esbuild",
    path.join(rootDir, "apps/api/src/worker.ts"),
    "--bundle",
    "--format=esm",
    "--platform=browser",
    "--conditions=workerd,worker,browser,module,import",
    "--main-fields=browser,module,main",
    "--target=es2022",
    "--minify",
    `--outfile=${path.join(distDir, "worker.js")}`,
  ],
  { cwd: rootDir, stdio: "inherit" },
);

if (esbuildRes.status !== 0) {
  throw new Error("Failed to bundle Cloudflare Worker for clubroster package");
}

// 2. Copy pre-built SDK and Console static assets
fs.cpSync(path.join(rootDir, "packages/sdk/dist"), path.join(assetsDir, "sdk"), {
  recursive: true,
});
fs.cpSync(path.join(rootDir, "apps/console/dist"), path.join(assetsDir, "console"), {
  recursive: true,
});

// 3. Copy versioned D1 SQL migrations
fs.cpSync(path.join(rootDir, "apps/api/migrations"), migrationsDir, {
  recursive: true,
});

// 4. Copy clean club wrangler template and README
fs.copyFileSync(
  path.join(rootDir, "wrangler.club.example.jsonc"),
  path.join(templatesDir, "wrangler.club.example.jsonc"),
);
fs.copyFileSync(path.join(rootDir, "README.md"), path.join(pkgDir, "README.md"));

// Ensure CLI binary is executable
fs.chmodSync(path.join(pkgDir, "bin/clubroster.mjs"), 0o755);

const workerSizeKb = (fs.statSync(path.join(distDir, "worker.js")).size / 1024).toFixed(1);
console.log(`Built publishable clubroster package in ${pkgDir} (worker.js: ${workerSizeKb} KB)`);
