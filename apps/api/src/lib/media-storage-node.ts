import fs from "node:fs";
import path from "node:path";
import { isValidMediaStorageKey, type MediaStorage } from "./media-storage.js";

export function createNodeLocalMediaStorage(baseDir: string): MediaStorage {
  const rootDir = path.resolve(process.cwd(), baseDir);

  function resolveSafePath(key: string): string | null {
    if (!isValidMediaStorageKey(key)) return null;
    const resolved = path.resolve(rootDir, key);
    if (!resolved.startsWith(`${rootDir}${path.sep}`) && resolved !== rootDir) {
      return null;
    }
    return resolved;
  }

  return {
    provider: "local",
    configured: true,
    async get(key) {
      const abs = resolveSafePath(key);
      if (!abs || !fs.existsSync(abs)) return null;
      const buf = fs.readFileSync(abs);
      return { data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
    },
    async put(key, data) {
      const abs = resolveSafePath(key);
      if (!abs) throw new Error("Invalid media storage key");
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, data);
    },
    async delete(key) {
      const abs = resolveSafePath(key);
      if (abs && fs.existsSync(abs)) {
        fs.unlinkSync(abs);
      }
    },
  };
}
