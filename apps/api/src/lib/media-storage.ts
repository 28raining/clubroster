import type { AppConfig } from "../config.js";
import type { R2BucketLike } from "./backup-storage.js";

export interface MediaStorage {
  provider: "r2" | "local" | "memory" | "none";
  configured: boolean;
  get(key: string): Promise<{ data: Uint8Array; contentType?: string } | null>;
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

const DEMO_ISOLATE_MEDIA_STORE = new Map<string, { data: Uint8Array; contentType: string }>();

export function isValidMediaStorageKey(key: string): boolean {
  if (!key || key.length > 220) return false;
  if (key.includes("..") || key.startsWith("/") || key.includes("\\")) return false;
  return /^[a-zA-Z0-9._/-]+$/.test(key);
}

export function createNoopMediaStorage(): MediaStorage {
  return {
    provider: "none",
    configured: false,
    async get() {
      return null;
    },
    async put() {
      throw new Error(
        "Media storage is not configured. Bind a Cloudflare R2 bucket (MEDIA_BUCKET or BACKUPS_BUCKET) in wrangler.jsonc to upload images.",
      );
    },
    async delete() {
      return;
    },
  };
}

export function createMemoryMediaStorage(
  backingStore?: Map<string, { data: Uint8Array; contentType: string }>,
): MediaStorage {
  const store = backingStore ?? new Map<string, { data: Uint8Array; contentType: string }>();
  return {
    provider: "memory",
    configured: true,
    async get(key) {
      const found = store.get(key);
      return found ? { data: new Uint8Array(found.data), contentType: found.contentType } : null;
    },
    async put(key, data, contentType) {
      store.set(key, { data: new Uint8Array(data), contentType });
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

export function createR2MediaStorage(bucket: R2BucketLike, prefix = "media"): MediaStorage {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const toFullKey = (k: string) =>
    cleanPrefix && !k.startsWith(`${cleanPrefix}/`) ? `${cleanPrefix}/${k}` : k;

  return {
    provider: "r2",
    configured: true,
    async get(key) {
      if (!isValidMediaStorageKey(key)) return null;
      const obj = await bucket.get(toFullKey(key));
      if (!obj) return null;
      const buf = await obj.arrayBuffer();
      return { data: new Uint8Array(buf) };
    },
    async put(key, data, contentType) {
      if (!isValidMediaStorageKey(key)) throw new Error("Invalid media storage key");
      await bucket.put(toFullKey(key), data, {
        httpMetadata: { contentType },
      });
    },
    async delete(key) {
      if (!isValidMediaStorageKey(key)) return;
      await bucket.delete(toFullKey(key));
    },
  };
}

export function createMediaStorage(
  config: AppConfig,
  opts?: {
    r2MediaBucket?: R2BucketLike;
    r2FallbackBucket?: R2BucketLike;
    localStorage?: MediaStorage;
    memoryFallback?: boolean;
  },
): MediaStorage {
  const bucket = opts?.r2MediaBucket ?? opts?.r2FallbackBucket;
  if (bucket) {
    return createR2MediaStorage(bucket, "media");
  }
  if (opts?.localStorage) {
    return opts.localStorage;
  }
  if (opts?.memoryFallback) {
    return createMemoryMediaStorage();
  }
  if (config.DEMO_MODE) {
    return createMemoryMediaStorage(DEMO_ISOLATE_MEDIA_STORE);
  }
  return createNoopMediaStorage();
}
