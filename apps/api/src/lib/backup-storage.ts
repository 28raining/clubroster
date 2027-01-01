import type { AppConfig } from "../config.js";

export type BackupKind = "daily" | "manual" | "pre-restore";

export interface BackupObjectMeta {
  key: string;
  kind: BackupKind;
  createdAt: string; // ISO-8601
  sizeBytes: number;
  label: string;
}

export interface BackupStorage {
  provider: "r2" | "s3" | "local" | "memory" | "none";
  configured: boolean;
  list(): Promise<BackupObjectMeta[]>;
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, data: Uint8Array, contentType?: string): Promise<BackupObjectMeta>;
  delete(key: string): Promise<void>;
}

export interface R2ObjectLike {
  key: string;
  size: number;
  uploaded?: Date;
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    objects: R2ObjectLike[];
    truncated?: boolean;
    cursor?: string;
  }>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<R2ObjectLike | null>;
  delete(keys: string | string[]): Promise<void>;
}

export function classifyBackupKey(key: string, fallbackDate?: Date): BackupObjectMeta & { sortTime: number } {
  const cleanKey = key.replace(/^\/+/, "");
  let kind: BackupKind = "manual";
  if (cleanKey.includes("pre-restore/") || cleanKey.includes("pre-restore-")) {
    kind = "pre-restore";
  } else if (cleanKey.includes("daily/") || /-\d{4}-\d{2}-\d{2}\.json(\.gz)?$/.test(cleanKey)) {
    kind = "daily";
  }

  let parsedDate: Date | null = null;
  const fullTsMatch = cleanKey.match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z/);
  if (fullTsMatch) {
    const d = new Date(`${fullTsMatch[1]}T${fullTsMatch[2]}:${fullTsMatch[3]}:${fullTsMatch[4]}Z`);
    if (!Number.isNaN(d.getTime())) parsedDate = d;
  } else {
    const dayMatch = cleanKey.match(/(\d{4}-\d{2}-\d{2})/);
    if (dayMatch) {
      const d = new Date(`${dayMatch[1]}T08:00:00Z`);
      if (!Number.isNaN(d.getTime())) parsedDate = d;
    }
  }
  const effectiveDate = fallbackDate && !Number.isNaN(fallbackDate.getTime())
    ? fallbackDate
    : (parsedDate ?? new Date());

  const kindLabel =
    kind === "pre-restore" ? "Pre-restore snapshot" : kind === "daily" ? "Daily backup" : "Manual backup";
  return {
    key: cleanKey,
    kind,
    createdAt: effectiveDate.toISOString(),
    sizeBytes: 0,
    label: `${effectiveDate.toISOString().slice(0, 16).replace("T", " ")} UTC — ${kindLabel}`,
    sortTime: effectiveDate.getTime(),
  };
}

export function isValidBackupKey(key: string): boolean {
  if (!key || key.length > 260) return false;
  if (key.includes("..") || key.startsWith("/") || key.includes("\\")) return false;
  return /^[a-zA-Z0-9._/-]+\.json(\.gz)?$/.test(key);
}

export function createNoopBackupStorage(): BackupStorage {
  return {
    provider: "none",
    configured: false,
    async list() {
      return [];
    },
    async get() {
      return null;
    },
    async put() {
      throw new Error(
        "Backup storage is not configured. Bind a Cloudflare R2 bucket (BACKUPS_BUCKET) or set BACKUP_S3_BUCKET to store backups.",
      );
    },
    async delete() {
      return;
    },
  };
}

const DEMO_ISOLATE_BACKUP_STORE = new Map<string, { data: Uint8Array; uploaded: Date }>();

export function createMemoryBackupStorage(
  backingStore?: Map<string, { data: Uint8Array; uploaded: Date }>,
): BackupStorage {
  const store = backingStore ?? new Map<string, { data: Uint8Array; uploaded: Date }>();

  return {
    provider: "memory",
    configured: true,
    async list() {
      const items = Array.from(store.entries()).map(([key, val]) => {
        const meta = classifyBackupKey(key, val.uploaded);
        return {
          key: meta.key,
          kind: meta.kind,
          createdAt: meta.createdAt,
          sizeBytes: val.data.byteLength,
          label: meta.label,
          sortTime: meta.sortTime,
        };
      });
      items.sort((a, b) => b.sortTime - a.sortTime);
      return items.map(({ sortTime: _s, ...rest }) => rest);
    },
    async get(key) {
      const found = store.get(key);
      return found ? new Uint8Array(found.data) : null;
    },
    async put(key, data) {
      const now = new Date();
      store.set(key, { data: new Uint8Array(data), uploaded: now });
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
      store.delete(key);
    },
  };
}

export function createR2BackupStorage(bucket: R2BucketLike, prefix = "clubroster"): BackupStorage {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const toFullKey = (k: string) =>
    cleanPrefix && !k.startsWith(`${cleanPrefix}/`) ? `${cleanPrefix}/${k}` : k;
  const fromFullKey = (k: string) =>
    cleanPrefix && k.startsWith(`${cleanPrefix}/`) ? k.slice(cleanPrefix.length + 1) : k;

  return {
    provider: "r2",
    configured: true,
    async list() {
      const results: Array<BackupObjectMeta & { sortTime: number }> = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page += 1) {
        const res = await bucket.list({
          prefix: cleanPrefix ? `${cleanPrefix}/` : undefined,
          cursor,
          limit: 500,
        });
        for (const obj of res.objects) {
          const relKey = fromFullKey(obj.key);
          if (!isValidBackupKey(relKey)) continue;
          const meta = classifyBackupKey(relKey, obj.uploaded);
          results.push({
            ...meta,
            sizeBytes: obj.size,
          });
        }
        if (!res.truncated || !res.cursor) break;
        cursor = res.cursor;
      }
      results.sort((a, b) => b.sortTime - a.sortTime);
      return results.map(({ sortTime: _s, ...rest }) => rest);
    },
    async get(key) {
      if (!isValidBackupKey(key)) return null;
      const obj = await bucket.get(toFullKey(key));
      if (!obj) return null;
      const buf = await obj.arrayBuffer();
      return new Uint8Array(buf);
    },
    async put(key, data, contentType = "application/gzip") {
      if (!isValidBackupKey(key)) throw new Error("Invalid backup key");
      const now = new Date();
      await bucket.put(toFullKey(key), data, {
        httpMetadata: { contentType },
      });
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
      if (!isValidBackupKey(key)) return;
      await bucket.delete(toFullKey(key));
    },
  };
}

// --- Zero-dependency Web Crypto AWS SigV4 S3-Compatible Storage ---
// Works on both Cloudflare Workers and Node.js with AWS S3, Backblaze B2, MinIO, or Cloudflare R2.

const textEncoder = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? textEncoder.encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return toHex(digest);
}

async function hmacSha256(key: Uint8Array | string, data: string): Promise<Uint8Array> {
  const keyBytes = typeof key === "string" ? textEncoder.encode(key) : key;
  const keyCopy = new Uint8Array(keyBytes.byteLength);
  keyCopy.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyCopy,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, textEncoder.encode(data));
  return new Uint8Array(sig);
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export interface S3StorageOptions {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string;
  prefix?: string;
  fetchImpl?: typeof fetch;
}

export function createS3BackupStorage(opts: S3StorageOptions): BackupStorage {
  const fetchFn = opts.fetchImpl ?? fetch;
  const cleanPrefix = (opts.prefix ?? "clubroster").replace(/^\/+|\/+$/g, "");
  const region = opts.region || "us-east-1";
  const baseEndpoint = opts.endpoint
    ? opts.endpoint.replace(/\/+$/, "")
    : `https://s3.${region}.amazonaws.com`;

  const toFullKey = (k: string) =>
    cleanPrefix && !k.startsWith(`${cleanPrefix}/`) ? `${cleanPrefix}/${k}` : k;
  const fromFullKey = (k: string) =>
    cleanPrefix && k.startsWith(`${cleanPrefix}/`) ? k.slice(cleanPrefix.length + 1) : k;

  async function signedFetch(params: {
    method: "GET" | "PUT" | "DELETE";
    pathKey?: string;
    query?: Record<string, string>;
    body?: Uint8Array;
    contentType?: string;
  }): Promise<Response> {
    const encodedBucket = encodeRfc3986(opts.bucket);
    const encodedPath = params.pathKey
      ? params.pathKey
          .split("/")
          .map((seg) => encodeRfc3986(seg))
          .join("/")
      : "";
    const canonicalUri = encodedPath ? `/${encodedBucket}/${encodedPath}` : `/${encodedBucket}`;

    const queryEntries = Object.entries(params.query ?? {}).sort(([a], [b]) => a.localeCompare(b));
    const canonicalQuery = queryEntries
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join("&");

    const url = `${baseEndpoint}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
    const host = new URL(url).host;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = await sha256Hex(params.body ?? new Uint8Array(0));

    const headerMap: Record<string, string> = {
      host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (params.contentType) {
      headerMap["content-type"] = params.contentType;
    }

    const sortedHeaderKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headerMap[k]}\n`).join("");
    const signedHeaders = sortedHeaderKeys.join(";");

    const canonicalRequest = [
      params.method,
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      await sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = await hmacSha256(`AWS4${opts.secretAccessKey}`, dateStamp);
    const kRegion = await hmacSha256(kDate, region);
    const kService = await hmacSha256(kRegion, "s3");
    const kSigning = await hmacSha256(kService, "aws4_request");
    const signature = toHex(await hmacSha256(kSigning, stringToSign));

    const authorization = `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const reqHeaders: Record<string, string> = {
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
      ...(params.contentType ? { "Content-Type": params.contentType } : {}),
    };

    const bodyInit = params.body
      ? (() => {
          const copy = new Uint8Array(params.body.byteLength);
          copy.set(params.body);
          return copy.buffer;
        })()
      : undefined;

    return fetchFn(url, {
      method: params.method,
      headers: reqHeaders,
      body: bodyInit,
    });
  }

  return {
    provider: "s3",
    configured: true,
    async list() {
      const res = await signedFetch({
        method: "GET",
        query: {
          "list-type": "2",
          ...(cleanPrefix ? { prefix: `${cleanPrefix}/` } : {}),
          "max-keys": "1000",
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`S3 ListObjectsV2 failed (${res.status}): ${text.slice(0, 200)}`);
      }
      const xml = await res.text();
      const items: Array<BackupObjectMeta & { sortTime: number }> = [];
      const blockRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
      let match: RegExpExecArray | null;
      while ((match = blockRegex.exec(xml)) !== null) {
        const block = match[1];
        const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/);
        if (!keyMatch) continue;
        const fullKey = decodeXmlEntities(keyMatch[1]);
        const relKey = fromFullKey(fullKey);
        if (!isValidBackupKey(relKey)) continue;
        const sizeMatch = block.match(/<Size>(\d+)<\/Size>/);
        const lastModMatch = block.match(/<LastModified>([\s\S]*?)<\/LastModified>/);
        const uploaded = lastModMatch ? new Date(lastModMatch[1]) : undefined;
        const meta = classifyBackupKey(relKey, uploaded);
        items.push({
          ...meta,
          sizeBytes: sizeMatch ? Number(sizeMatch[1]) : 0,
        });
      }
      items.sort((a, b) => b.sortTime - a.sortTime);
      return items.map(({ sortTime: _s, ...rest }) => rest);
    },
    async get(key) {
      if (!isValidBackupKey(key)) return null;
      const res = await signedFetch({ method: "GET", pathKey: toFullKey(key) });
      if (res.status === 404) return null;
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`S3 GetObject failed (${res.status}): ${text.slice(0, 200)}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    },
    async put(key, data, contentType = "application/gzip") {
      if (!isValidBackupKey(key)) throw new Error("Invalid backup key");
      const res = await signedFetch({
        method: "PUT",
        pathKey: toFullKey(key),
        body: data,
        contentType,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`S3 PutObject failed (${res.status}): ${text.slice(0, 200)}`);
      }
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
      if (!isValidBackupKey(key)) return;
      const res = await signedFetch({ method: "DELETE", pathKey: toFullKey(key) });
      if (!res.ok && res.status !== 404) {
        const text = await res.text().catch(() => "");
        throw new Error(`S3 DeleteObject failed (${res.status}): ${text.slice(0, 200)}`);
      }
    },
  };
}

export function createBackupStorage(
  config: AppConfig,
  opts?: { r2Bucket?: R2BucketLike; localStorage?: BackupStorage; memoryFallback?: boolean },
): BackupStorage {
  if (opts?.r2Bucket) {
    return createR2BackupStorage(opts.r2Bucket, config.BACKUP_S3_PREFIX || "clubroster");
  }
  if (
    config.BACKUP_S3_BUCKET &&
    config.BACKUP_S3_ACCESS_KEY_ID &&
    config.BACKUP_S3_SECRET_ACCESS_KEY
  ) {
    return createS3BackupStorage({
      bucket: config.BACKUP_S3_BUCKET,
      region: config.BACKUP_S3_REGION || "us-east-1",
      endpoint: config.BACKUP_S3_ENDPOINT || undefined,
      accessKeyId: config.BACKUP_S3_ACCESS_KEY_ID,
      secretAccessKey: config.BACKUP_S3_SECRET_ACCESS_KEY,
      prefix: config.BACKUP_S3_PREFIX || "clubroster",
    });
  }
  if (opts?.localStorage) {
    return opts.localStorage;
  }
  if (opts?.memoryFallback) {
    return createMemoryBackupStorage();
  }
  if (config.DEMO_MODE) {
    return createMemoryBackupStorage(DEMO_ISOLATE_BACKUP_STORE);
  }
  return createNoopBackupStorage();
}
