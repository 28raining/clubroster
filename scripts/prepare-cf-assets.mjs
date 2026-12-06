import fs from "node:fs";
import path from "node:path";

const EXCLUDED_NAMES = new Set([
  "node_modules",
  "dist-cf",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "tsconfig.json",
]);

const EXCLUDED_PATTERNS = [
  /^wrangler(\.[^.]+)?\.(jsonc?|toml)$/i,
  /^docker-compose(\.[^.]+)?\.ya?ml$/i,
  /^dockerfile(\.[^.]+)?$/i,
  /\.(sql|md|ts|tsx|mjs|cjs|sh|env|bak|log)$/i,
];

/**
 * Security filter for copying a club's static site directory into public Workers Static Assets.
 * Prevents leaking `.git/`, `.env*`, `.wrangler/`, `wrangler*.jsonc`, seed `.sql`, or repo docs
 * even if someone points `CLUB_SITE_DIR` at a club repository root instead of `site/`.
 */
export function shouldCopyStaticAsset(srcPath, siteDir) {
  const rel = path.relative(siteDir, srcPath);
  if (!rel || rel === "") return true;

  const segments = rel.split(path.sep);
  for (const seg of segments) {
    // Block all dotfiles / dot-directories (.git, .env, .wrangler, .DS_Store, .github)
    if (seg.startsWith(".")) return false;
    if (EXCLUDED_NAMES.has(seg)) return false;
  }

  const base = segments[segments.length - 1];
  for (const pattern of EXCLUDED_PATTERNS) {
    if (pattern.test(base)) return false;
  }

  return true;
}

export function prepareCfAssets({ siteDir, sdkDistDir, consoleDistDir, outDir }) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  if (fs.existsSync(siteDir)) {
    fs.cpSync(siteDir, outDir, {
      recursive: true,
      filter: (src) => shouldCopyStaticAsset(src, siteDir),
    });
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
}

// Run when invoked directly via `node scripts/prepare-cf-assets.mjs`
const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  const rootDir = process.cwd();
  const outDir = path.join(rootDir, "dist-cf");
  const siteDir = path.resolve(rootDir, process.env.CLUB_SITE_DIR || "examples/demo-club");
  const sdkDistDir = path.join(rootDir, "packages/sdk/dist");
  const consoleDistDir = path.join(rootDir, "apps/console/dist");

  prepareCfAssets({ siteDir, sdkDistDir, consoleDistDir, outDir });
  console.log(`Prepared Cloudflare Workers static assets in ${outDir} (site: ${siteDir})`);
}
