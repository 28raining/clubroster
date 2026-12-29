import fs from "node:fs";
import path from "node:path";
import {
  classifyBackupKey,
  isValidBackupKey,
  type BackupObjectMeta,
  type BackupStorage,
} from "./backup-storage.js";

function walkFiles(dir: string, rootDir: string, out: Array<{ relKey: string; absPath: string; stat: fs.Stats }>) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(abs, rootDir, out);
    } else if (entry.isFile()) {
      const relKey = path.relative(rootDir, abs).split(path.sep).join("/");
      if (isValidBackupKey(relKey)) {
        out.push({ relKey, absPath: abs, stat: fs.statSync(abs) });
      }
    }
  }
}

export function createNodeLocalBackupStorage(baseDir: string): BackupStorage {
  const rootDir = path.resolve(process.cwd(), baseDir);

  function resolveSafePath(key: string): string | null {
    if (!isValidBackupKey(key)) return null;
    const resolved = path.resolve(rootDir, key);
    if (!resolved.startsWith(`${rootDir}${path.sep}`) && resolved !== rootDir) {
      return null;
    }
    return resolved;
  }

  return {
    provider: "local",
    configured: true,
    async list() {
      const found: Array<{ relKey: string; absPath: string; stat: fs.Stats }> = [];
      walkFiles(rootDir, rootDir, found);
      const items: Array<BackupObjectMeta & { sortTime: number }> = found.map((f) => {
        const meta = classifyBackupKey(f.relKey, f.stat.mtime);
        return {
          ...meta,
          sizeBytes: f.stat.size,
        };
      });
      items.sort((a, b) => b.sortTime - a.sortTime);
      return items.map(({ sortTime: _s, ...rest }) => rest);
    },
    async get(key) {
      const abs = resolveSafePath(key);
      if (!abs || !fs.existsSync(abs)) return null;
      const buf = fs.readFileSync(abs);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    },
    async put(key, data) {
      const abs = resolveSafePath(key);
      if (!abs) throw new Error("Invalid backup key");
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, data);
      const now = new Date();
      const meta = classifyBackupKey(key, now);
      return {
        key: meta.key,
        kind: meta.kind,
        createdAt: meta.createdAt,
        sizeBytes: data.byteLength,
        label: meta.label,
      };
    },
    async delete(key) {
      const abs = resolveSafePath(key);
      if (abs && fs.existsSync(abs)) {
        fs.unlinkSync(abs);
      }
    },
  };
}
