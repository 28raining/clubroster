import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const outDir = path.join(rootDir, "dist-cf");
const siteDir = path.resolve(rootDir, process.env.CLUB_SITE_DIR || "examples/demo-club");
const sdkDistDir = path.join(rootDir, "packages/sdk/dist");
const consoleDistDir = path.join(rootDir, "apps/console/dist");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

if (fs.existsSync(siteDir)) {
  fs.cpSync(siteDir, outDir, { recursive: true });
} else {
  throw new Error(`Club static site directory not found: ${siteDir}`);
}

if (fs.existsSync(sdkDistDir)) {
  fs.cpSync(sdkDistDir, path.join(outDir, "sdk"), { recursive: true });
} else {
  throw new Error(`SDK dist directory not found (run pnpm build first): ${sdkDistDir}`);
}

if (fs.existsSync(consoleDistDir)) {
  fs.cpSync(consoleDistDir, path.join(outDir, "console"), { recursive: true });
} else {
  throw new Error(`Console dist directory not found (run pnpm build first): ${consoleDistDir}`);
}

console.log(`Prepared Cloudflare Workers static assets in ${outDir} (site: ${siteDir})`);
