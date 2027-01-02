import type { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { MediaTagSchema, UpdateMediaSchema, UploadMediaSchema } from "@clubroster/shared";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { events, mediaAssets, type EventImageRow } from "../db/schema.js";
import { readJsonBody, requireRole, type AppEnv } from "../lib/auth-context.js";
import { logAudit } from "../lib/audit.js";
import type { MediaStorage } from "../lib/media-storage.js";

const MAX_MEDIA_BYTES = 3 * 1024 * 1024; // 3 MB hard cap (browser compresses uploads to ~150-300 KB)

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function detectImageMimeFromMagicBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  // GIF: GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return "image/gif";
  }
  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function decodeBase64ToBytes(raw: string): Uint8Array {
  let b64 = raw.trim();
  const dataUri = b64.match(/^data:[^;]+;base64,/i);
  if (dataUri) b64 = b64.slice(dataUri[0].length);
  b64 = b64.replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function collectEventUsage(
  eventRows: Array<{ id: string; title: string; images: EventImageRow[] | null }>,
): Map<string, Array<{ id: string; title: string }>> {
  const usageById = new Map<string, Array<{ id: string; title: string }>>();
  for (const ev of eventRows) {
    const imgs = Array.isArray(ev.images) ? ev.images : [];
    const seen = new Set<string>();
    for (const img of imgs) {
      let mid = img.mediaId ?? null;
      if (!mid && img.url) {
        const m = img.url.match(/\/api\/v1\/media\/([^/?#]+)/);
        if (m) mid = decodeURIComponent(m[1]);
      }
      if (!mid || seen.has(mid)) continue;
      seen.add(mid);
      const list = usageById.get(mid) ?? [];
      list.push({ id: ev.id, title: ev.title });
      usageById.set(mid, list);
    }
  }
  return usageById;
}

export function registerMediaRoutes(
  app: Hono<AppEnv>,
  deps: {
    db: Database;
    config: AppConfig;
    storage: MediaStorage;
  },
) {
  const { db, config, storage } = deps;
  const appUrlBase = config.APP_URL.replace(/\/+$/, "");

  // Public edge-cacheable image serving route
  app.get("/api/v1/media/:id", async (c) => {
    const id = c.req.param("id");
    const [asset] = await db
      .select({
        id: mediaAssets.id,
        storageKey: mediaAssets.storageKey,
        mimeType: mediaAssets.mimeType,
        fileName: mediaAssets.fileName,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .limit(1);

    if (!asset) return c.json({ error: "Media not found" }, 404);
    if (!storage.configured) {
      return c.json({ error: "Media storage is not configured" }, 503);
    }

    const blob = await storage.get(asset.storageKey);
    if (!blob) return c.json({ error: "Media binary not found" }, 404);

    const copy = new Uint8Array(blob.data.byteLength);
    copy.set(blob.data);
    return new Response(copy.buffer, {
      status: 200,
      headers: {
        "Content-Type": asset.mimeType || blob.contentType || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  // List Media Library items (coach/admin) with event usage counts
  app.get("/api/v1/admin/media", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;

    const tagFilter = (c.req.query("tag") ?? "").trim().toLowerCase();
    const q = (c.req.query("q") ?? "").trim().toLowerCase();

    const [rows, eventRows] = await Promise.all([
      db
        .select()
        .from(mediaAssets)
        .where(
          tagFilter && ["events", "emails", "general"].includes(tagFilter)
            ? eq(mediaAssets.tag, tagFilter)
            : undefined,
        )
        .orderBy(desc(mediaAssets.createdAt))
        .limit(500),
      db
        .select({ id: events.id, title: events.title, images: events.images })
        .from(events),
    ]);

    const usageMap = collectEventUsage(eventRows);
    const filtered = q
      ? rows.filter(
          (r) =>
            r.fileName.toLowerCase().includes(q) ||
            r.alt.toLowerCase().includes(q) ||
            r.tag.toLowerCase().includes(q),
        )
      : rows;

    const items = filtered.map((r) => {
      const usedBy = usageMap.get(r.id) ?? [];
      return {
        id: r.id,
        fileName: r.fileName,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        width: r.width,
        height: r.height,
        alt: r.alt,
        tag: r.tag,
        url: `/api/v1/media/${r.id}`,
        fullUrl: `${appUrlBase}/api/v1/media/${r.id}`,
        usedByEventCount: usedBy.length,
        usedByEventTitles: usedBy.map((u) => u.title),
        createdAt: r.createdAt,
      };
    });

    return c.json({
      storageProvider: storage.provider,
      configured: storage.configured,
      items,
    });
  });

  // Upload image to Media Library (supports multipart/form-data OR JSON base64 for MCP/REST)
  app.post("/api/v1/admin/media", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    if (!storage.configured) {
      return c.json(
        {
          error:
            "Media storage is not configured. Bind a Cloudflare R2 bucket (MEDIA_BUCKET or BACKUPS_BUCKET) in wrangler.jsonc to upload images.",
        },
        400,
      );
    }

    const contentType = (c.req.header("content-type") ?? "").toLowerCase();
    let fileName = "image.webp";
    let declaredMime = "";
    let bytes: Uint8Array;
    let alt = "";
    let tag: "events" | "emails" | "general" = "general";
    let width: number | null = null;
    let height: number | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await c.req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return c.json({ error: "Missing 'file' field in multipart upload." }, 400);
      }
      fileName = (file.name || "image.webp").slice(0, 180);
      declaredMime = (file.type || "").toLowerCase();
      bytes = new Uint8Array(await file.arrayBuffer());
      alt = String(formData.get("alt") ?? "").trim().slice(0, 240);
      const rawTag = String(formData.get("tag") ?? "general").trim().toLowerCase();
      const parsedTag = MediaTagSchema.safeParse(rawTag);
      tag = parsedTag.success ? parsedTag.data : "general";
      const rawW = Number(formData.get("width") ?? "");
      const rawH = Number(formData.get("height") ?? "");
      if (Number.isInteger(rawW) && rawW > 0 && rawW <= 12000) width = rawW;
      if (Number.isInteger(rawH) && rawH > 0 && rawH <= 12000) height = rawH;
    } else {
      const body = await readJsonBody(c);
      const parsed = UploadMediaSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: "Invalid media upload payload", details: parsed.error.flatten() }, 400);
      }
      fileName = parsed.data.fileName;
      declaredMime = parsed.data.mimeType;
      alt = parsed.data.alt;
      tag = parsed.data.tag;
      width = parsed.data.width ?? null;
      height = parsed.data.height ?? null;
      try {
        bytes = decodeBase64ToBytes(parsed.data.dataBase64);
      } catch {
        return c.json({ error: "Invalid base64 image data." }, 400);
      }
    }

    if (bytes.byteLength === 0) {
      return c.json({ error: "Uploaded image is empty." }, 400);
    }
    if (bytes.byteLength > MAX_MEDIA_BYTES) {
      return c.json(
        { error: "Image must be 3 MB or smaller. Resize/compress before uploading." },
        400,
      );
    }

    const detectedMime = detectImageMimeFromMagicBytes(bytes);
    if (!detectedMime || !EXT_BY_MIME[detectedMime]) {
      return c.json(
        { error: "Unsupported image file. Allowed formats: JPEG, PNG, WebP, or GIF." },
        400,
      );
    }
    if (declaredMime && declaredMime !== detectedMime && !(declaredMime === "image/jpg" && detectedMime === "image/jpeg")) {
      // Trust magic-byte detected MIME type for safe serving
      declaredMime = detectedMime;
    }

    const id = crypto.randomUUID();
    const ext = EXT_BY_MIME[detectedMime];
    const storageKey = `${id}.${ext}`;

    await storage.put(storageKey, bytes, detectedMime);

    const [created] = await db
      .insert(mediaAssets)
      .values({
        id,
        storageKey,
        fileName,
        mimeType: detectedMime,
        sizeBytes: bytes.byteLength,
        width,
        height,
        alt,
        tag,
        uploadedBy: actor.userId,
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "media.uploaded",
      targetType: "media",
      targetId: created.id,
      metadata: {
        fileName: created.fileName,
        mimeType: created.mimeType,
        sizeBytes: created.sizeBytes,
        tag: created.tag,
        provider: storage.provider,
      },
    });

    return c.json(
      {
        ok: true,
        media: {
          id: created.id,
          fileName: created.fileName,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          width: created.width,
          height: created.height,
          alt: created.alt,
          tag: created.tag,
          url: `/api/v1/media/${created.id}`,
          fullUrl: `${appUrlBase}/api/v1/media/${created.id}`,
          usedByEventCount: 0,
          usedByEventTitles: [],
          createdAt: created.createdAt,
        },
      },
      201,
    );
  });

  // Update media alt text / tag
  app.patch("/api/v1/admin/media/:id", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;

    const id = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = UpdateMediaSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid media update payload", details: parsed.error.flatten() }, 400);
    }

    const patch: Partial<typeof mediaAssets.$inferInsert> = {};
    if (parsed.data.alt !== undefined) patch.alt = parsed.data.alt;
    if (parsed.data.tag !== undefined) patch.tag = parsed.data.tag;

    const [updated] = await db
      .update(mediaAssets)
      .set(patch)
      .where(eq(mediaAssets.id, id))
      .returning();

    if (!updated) return c.json({ error: "Media not found" }, 404);

    return c.json({
      ok: true,
      media: {
        ...updated,
        url: `/api/v1/media/${updated.id}`,
        fullUrl: `${appUrlBase}/api/v1/media/${updated.id}`,
      },
    });
  });

  // Delete media asset (warns with 409 if used by events unless ?force=true)
  app.delete("/api/v1/admin/media/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const id = c.req.param("id");
    const force = c.req.query("force") === "true";

    const [asset] = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .limit(1);
    if (!asset) return c.json({ error: "Media not found" }, 404);

    const eventRows = await db
      .select({ id: events.id, title: events.title, images: events.images })
      .from(events);
    const usageMap = collectEventUsage(eventRows);
    const usedBy = usageMap.get(id) ?? [];

    if (usedBy.length > 0 && !force) {
      return c.json(
        {
          error: `This image is attached to ${usedBy.length} event${usedBy.length === 1 ? "" : "s"} (${usedBy.map((u) => u.title).slice(0, 3).join(", ")}). Confirm delete with force=true to remove it everywhere.`,
          code: "MEDIA_IN_USE",
          usedByEventCount: usedBy.length,
          usedByEventTitles: usedBy.map((u) => u.title),
        },
        409,
      );
    }

    // Detach deleted media from any referencing events
    if (usedBy.length > 0) {
      const targetUrl = `/api/v1/media/${id}`;
      for (const u of usedBy) {
        const ev = eventRows.find((e) => e.id === u.id);
        if (!ev || !Array.isArray(ev.images)) continue;
        const nextImgs = ev.images.filter(
          (img) => img.mediaId !== id && !img.url.endsWith(targetUrl),
        );
        await db.update(events).set({ images: nextImgs }).where(eq(events.id, u.id));
      }
    }

    await storage.delete(asset.storageKey);
    await db.delete(mediaAssets).where(eq(mediaAssets.id, id));

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "media.deleted",
      targetType: "media",
      targetId: id,
      metadata: {
        fileName: asset.fileName,
        detachedFromEvents: usedBy.length,
      },
    });

    return c.json({ ok: true, deletedId: id, detachedFromEvents: usedBy.length });
  });
}
