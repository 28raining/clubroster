#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8"));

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

function shouldCopyStaticAsset(srcPath, siteDir) {
  const rel = path.relative(siteDir, srcPath);
  if (!rel || rel === "") return true;
  const segments = rel.split(path.sep);
  for (const seg of segments) {
    if (seg.startsWith(".")) return false;
    if (EXCLUDED_NAMES.has(seg)) return false;
  }
  const base = segments[segments.length - 1];
  for (const pattern of EXCLUDED_PATTERNS) {
    if (pattern.test(base)) return false;
  }
  return true;
}

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

function readDatabaseName(configPath) {
  if (!fs.existsSync(configPath)) return null;
  const raw = fs.readFileSync(configPath, "utf8");
  const match = raw.match(/"database_name"\s*:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

function runWrangler(args, cwd) {
  const res = spawnSync("npx", ["wrangler", ...args], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function prepareAssets({ siteDir, outDir }) {
  const sdkDistDir = path.join(pkgRoot, "assets", "sdk");
  const consoleDistDir = path.join(pkgRoot, "assets", "console");

  if (!fs.existsSync(siteDir)) {
    console.error(`Error: Club static site directory not found: ${siteDir}`);
    process.exit(1);
  }
  if (!fs.existsSync(sdkDistDir) || !fs.existsSync(consoleDistDir)) {
    console.error(
      `Error: Bundled ClubRoster assets not found in ${pkgRoot}/assets. Reinstall clubroster or run pnpm build:pkg in the monorepo.`,
    );
    process.exit(1);
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.cpSync(siteDir, outDir, {
    recursive: true,
    filter: (src) => shouldCopyStaticAsset(src, siteDir),
  });
  fs.cpSync(sdkDistDir, path.join(outDir, "sdk"), { recursive: true });
  fs.cpSync(consoleDistDir, path.join(outDir, "console"), { recursive: true });
  console.log(`Prepared Cloudflare Workers static assets in ${outDir} (site: ${siteDir})`);
}

function initClubRepo(flags) {
  const targetDir = path.resolve(process.cwd(), String(flags.dir || "."));
  const clubName = String(flags.name || "My Sports Club");
  const shortName = String(
    flags.short ||
      clubName
        .split(/\s+/)
        .map((w) => w[0] || "")
        .join("")
        .toUpperCase()
        .slice(0, 6) ||
      "CLUB",
  );
  const slug = shortName.toLowerCase().replace(/[^a-z0-9]/g, "") || "myclub";

  fs.mkdirSync(path.join(targetDir, "site"), { recursive: true });
  fs.mkdirSync(path.join(targetDir, ".github", "workflows"), { recursive: true });

  const pkgPath = path.join(targetDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          name: `${slug}-website`,
          private: true,
          scripts: {
            dev: "clubroster dev",
            prepare: "clubroster prepare",
            migrate: "clubroster migrate",
            deploy: "clubroster deploy",
          },
          dependencies: {
            clubroster: `^${pkgJson.version}`,
          },
          devDependencies: {
            wrangler: "^4.0.0",
          },
        },
        null,
        2,
      ) + "\n",
    );
  }

  const wranglerPath = path.join(targetDir, "wrangler.jsonc");
  if (!fs.existsSync(wranglerPath)) {
    const templatePath = path.join(pkgRoot, "templates", "wrangler.club.example.jsonc");
    let content = fs.existsSync(templatePath)
      ? fs.readFileSync(templatePath, "utf8")
      : "";
    content = content
      .replace(/myclub-clubroster/g, `${slug}-clubroster`)
      .replace(/myclub-db/g, `${slug}-db`)
      .replace(/myclub-backups/g, `${slug}-backups`)
      .replace(/Your Club Name/g, clubName)
      .replace(/"YCN"/g, `"${shortName}"`);
    fs.writeFileSync(wranglerPath, content);
  }

  const indexPath = path.join(targetDir, "site", "index.html");
  if (!fs.existsSync(indexPath)) {
    fs.writeFileSync(
      indexPath,
      `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${clubName}</title>
  <script src="/sdk/clubroster.js" defer></script>
  <style>
    :root { --cr-accent: #0284c7; }
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; color: #0f172a; background: #f8fafc; }
    header { display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; background: #fff; border-bottom: 1px solid #e2e8f0; }
    main { max-width: 960px; margin: 32px auto; padding: 0 20px; display: grid; gap: 32px; }
  </style>
</head>
<body>
  <header>
    <strong>${clubName}</strong>
    <cr-auth></cr-auth>
  </header>
  <main>
    <section>
      <h1>Welcome to ${clubName}</h1>
      <cr-calendar limit="5"></cr-calendar>
    </section>
    <section>
      <h2>Announcements</h2>
      <cr-announcements limit="5"></cr-announcements>
    </section>
  </main>
</body>
</html>
`,
    );
  }

  const gitignorePath = path.join(targetDir, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, "node_modules/\ndist-cf/\n.wrangler/\n.env*\n.DS_Store\n");
  }

  const deployWorkflowPath = path.join(targetDir, ".github", "workflows", "deploy.yml");
  if (!fs.existsSync(deployWorkflowPath)) {
    fs.writeFileSync(
      deployWorkflowPath,
      `name: Deploy ClubRoster Site

on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - name: Sync GitHub Secrets to Cloudflare Worker (if set)
        env:
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          CF_API_TOKEN: \${{ secrets.CF_API_TOKEN || secrets.CLOUDFLARE_API_TOKEN }}
          CF_ACCOUNT_ID: \${{ secrets.CF_ACCOUNT_ID || secrets.CLOUDFLARE_ACCOUNT_ID }}
          SESSION_SECRET: \${{ secrets.SESSION_SECRET }}
          JWT_SECRET: \${{ secrets.JWT_SECRET }}
          RESEND_API_KEY: \${{ secrets.RESEND_API_KEY }}
          POSTMARK_SERVER_TOKEN: \${{ secrets.POSTMARK_SERVER_TOKEN }}
          STRIPE_SECRET_KEY: \${{ secrets.STRIPE_SECRET_KEY }}
          STRIPE_WEBHOOK_SECRET: \${{ secrets.STRIPE_WEBHOOK_SECRET }}
          BACKUP_S3_BUCKET: \${{ secrets.BACKUP_S3_BUCKET }}
          BACKUP_S3_REGION: \${{ secrets.BACKUP_S3_REGION }}
          BACKUP_S3_ENDPOINT: \${{ secrets.BACKUP_S3_ENDPOINT }}
          BACKUP_S3_ACCESS_KEY_ID: \${{ secrets.BACKUP_S3_ACCESS_KEY_ID }}
          BACKUP_S3_SECRET_ACCESS_KEY: \${{ secrets.BACKUP_S3_SECRET_ACCESS_KEY }}
        run: |
          node -e '
            const keys = ["CF_ACCOUNT_ID","CF_API_TOKEN","SESSION_SECRET","JWT_SECRET","RESEND_API_KEY","POSTMARK_SERVER_TOKEN","STRIPE_SECRET_KEY","STRIPE_WEBHOOK_SECRET","BACKUP_S3_BUCKET","BACKUP_S3_REGION","BACKUP_S3_ENDPOINT","BACKUP_S3_ACCESS_KEY_ID","BACKUP_S3_SECRET_ACCESS_KEY"];
            const out = {};
            for (const k of keys) if (process.env[k]) out[k] = process.env[k];
            if (Object.keys(out).length > 0) require("fs").writeFileSync(".cf-secrets.json", JSON.stringify(out));
          '
          if [ -f .cf-secrets.json ]; then
            npx wrangler secret bulk .cf-secrets.json
            rm -f .cf-secrets.json
          fi
      - name: Migrate D1 & Deploy to Cloudflare Workers
        env:
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: npx clubroster deploy
`,
    );
  }

  const backupWorkflowPath = path.join(targetDir, ".github", "workflows", "backup.yml");
  if (!fs.existsSync(backupWorkflowPath)) {
    fs.writeFileSync(
      backupWorkflowPath,
      `name: Nightly Portable Club Backup (OIDC)

on:
  schedule:
    - cron: "0 4 * * *" # 04:00 UTC daily
  workflow_dispatch:

permissions:
  id-token: write
  contents: read

jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Resolve club URL from wrangler.jsonc
        id: cfg
        run: |
          DOMAIN=\$(node -e 'const fs=require("fs");const m=fs.readFileSync("wrangler.jsonc","utf8").match(/"CLUB_DOMAIN"\\s*:\\s*"([^"]+)"/);console.log(m?m[1]:"");')
          REPO_SET=\$(node -e 'const fs=require("fs");console.log(/"GITHUB_BACKUP_REPO"\\s*:\\s*"[^"]+"/.test(fs.readFileSync("wrangler.jsonc","utf8"))?"true":"false");')
          echo "app_url=\${BACKUP_APP_URL:-https://\${DOMAIN}}" >> "\$GITHUB_OUTPUT"
          echo "enabled=\${REPO_SET}" >> "\$GITHUB_OUTPUT"
        env:
          BACKUP_APP_URL: \${{ vars.BACKUP_APP_URL }}

      - name: Download portable backup via GitHub OIDC (zero secrets)
        if: steps.cfg.outputs.enabled == 'true'
        id: fetch
        run: |
          OIDC_TOKEN=\$(curl -fsSL -H "Authorization: bearer \$ACTIONS_ID_TOKEN_REQUEST_TOKEN" "\${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=\${{ steps.cfg.outputs.app_url }}" | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(d.value);')
          FILE="clubroster-backup-\$(date -u +%Y-%m-%d).json.gz"
          curl -fsSL -H "Authorization: Bearer \${OIDC_TOKEN}" "\${{ steps.cfg.outputs.app_url }}/api/v1/admin/backup?format=gz" -o "\${FILE}"
          echo "file=\${FILE}" >> "\$GITHUB_OUTPUT"

      - name: Archive backup as GitHub Actions Artifact (90 days, off-Cloudflare)
        if: steps.cfg.outputs.enabled == 'true'
        uses: actions/upload-artifact@v4
        with:
          name: clubroster-backup-\${{ github.run_id }}
          path: \${{ steps.fetch.outputs.file }}
          retention-days: 90

      # Optional: uncomment to also mirror nightly backups to AWS S3 via AWS OIDC (zero static AWS keys!)
      # - name: Configure AWS Credentials via OIDC
      #   if: steps.cfg.outputs.enabled == 'true' && vars.AWS_BACKUP_ROLE_ARN != ''
      #   uses: aws-actions/configure-aws-credentials@v4
      #   with:
      #     role-to-assume: \${{ vars.AWS_BACKUP_ROLE_ARN }}
      #     aws-region: \${{ vars.AWS_BACKUP_REGION || 'us-west-2' }}
      # - name: Upload backup to AWS S3
      #   if: steps.cfg.outputs.enabled == 'true' && vars.AWS_BACKUP_ROLE_ARN != ''
      #   run: aws s3 cp "\${{ steps.fetch.outputs.file }}" "s3://\${{ vars.AWS_BACKUP_BUCKET }}/clubroster/daily/\${{ steps.fetch.outputs.file }}"
`,
    );
  }

  const dependabotPath = path.join(targetDir, ".github", "dependabot.yml");
  if (!fs.existsSync(dependabotPath)) {
    fs.writeFileSync(
      dependabotPath,
      `version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
    allow:
      - dependency-name: "clubroster"
`,
    );
  }

  console.log(`Initialized decoupled ClubRoster club repo in ${targetDir}`);
  console.log(`Next steps:`);
  console.log(`  1. npx wrangler d1 create ${slug}-db --update-config=false`);
  console.log(`  2. Paste the returned database_id into wrangler.jsonc`);
  console.log(`  3. npm install && npx clubroster deploy`);
}

function printHelp() {
  console.log(`clubroster v${pkgJson.version} — Decoupled Club Management CLI

Usage:
  clubroster init [--dir .] [--name "My Club"] [--short MC]
      Scaffold a minimal club repo (site/, wrangler.jsonc, GitHub Actions, Dependabot).

  clubroster prepare [--site ./site] [--out ./dist-cf]
      Copy static site files (filtering dotfiles/secrets) + bundled SDK & Console into dist-cf/.

  clubroster dev [--config wrangler.jsonc] [--site ./site]
      Prepare static assets and start local Cloudflare Workers dev server.

  clubroster migrate [--config wrangler.jsonc] [--local]
      Apply pending ClubRoster D1 SQL migrations cleanly (-y).

  clubroster deploy [--config wrangler.jsonc] [--site ./site] [--skip-migrate]
      Prepare assets, apply pending remote D1 migrations, and deploy to Cloudflare Workers.

  clubroster version
      Print installed ClubRoster version.
`);
}

const [cmd, ...rest] = process.argv.slice(2);
const { flags } = parseFlags(rest);
const cwd = process.cwd();
const configPath = path.resolve(cwd, String(flags.config || process.env.WRANGLER_CONFIG || "wrangler.jsonc"));
const siteDir = path.resolve(cwd, String(flags.site || process.env.CLUB_SITE_DIR || "site"));
const outDir = path.resolve(cwd, String(flags.out || "dist-cf"));

switch (cmd) {
  case "init":
    initClubRepo(flags);
    break;
  case "prepare":
    prepareAssets({ siteDir, outDir });
    break;
  case "dev":
    prepareAssets({ siteDir, outDir });
    runWrangler(["dev", "-c", configPath], cwd);
    break;
  case "migrate": {
    const dbName = readDatabaseName(configPath);
    if (!dbName) {
      console.error(`Error: Could not find "database_name" in ${configPath}`);
      process.exit(1);
    }
    const locFlag = flags.local ? "--local" : "--remote";
    runWrangler(["d1", "migrations", "apply", dbName, locFlag, "-y", "-c", configPath], cwd);
    break;
  }
  case "deploy": {
    prepareAssets({ siteDir, outDir });
    if (!flags["skip-migrate"]) {
      const dbName = readDatabaseName(configPath);
      if (dbName) {
        runWrangler(["d1", "migrations", "apply", dbName, "--remote", "-y", "-c", configPath], cwd);
      }
    }
    runWrangler(["deploy", "-c", configPath], cwd);
    break;
  }
  case "version":
  case "--version":
  case "-v":
    console.log(pkgJson.version);
    break;
  default:
    printHelp();
    break;
}
