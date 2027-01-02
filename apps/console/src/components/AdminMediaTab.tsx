import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, type MediaAssetItem } from "../api";

export type MediaTag = "events" | "emails" | "general";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function compressImageFile(
  file: File,
  maxDim = 1600,
): Promise<{
  blob: Blob;
  fileName: string;
  mimeType: string;
  width?: number;
  height?: number;
}> {
  // Keep GIFs untouched so animations are preserved
  if (file.type === "image/gif") {
    return {
      blob: file,
      fileName: file.name,
      mimeType: "image/gif",
    };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;
      if (!origW || !origH) {
        resolve({ blob: file, fileName: file.name, mimeType: file.type || "image/jpeg" });
        return;
      }

      const scale = Math.min(1, maxDim / Math.max(origW, origH));
      const targetW = Math.max(1, Math.round(origW * scale));
      const targetH = Math.max(1, Math.round(origH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({
          blob: file,
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          width: origW,
          height: origH,
        });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      // Prefer WebP for best compression; fall back to JPEG if browser cannot encode WebP
      const tryFormat = (mime: "image/webp" | "image/jpeg", quality: number) =>
        new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), mime, quality));

      void (async () => {
        let outBlob = await tryFormat("image/webp", 0.82);
        let outMime = "image/webp";
        let outExt = "webp";
        if (!outBlob || outBlob.type !== "image/webp") {
          outBlob = await tryFormat("image/jpeg", 0.84);
          outMime = "image/jpeg";
          outExt = "jpg";
        }

        // If original wasn't resized and is already smaller (and a supported type), keep original
        const supported = new Set(["image/jpeg", "image/png", "image/webp"]);
        if (
          scale === 1 &&
          supported.has(file.type) &&
          (!outBlob || file.size <= outBlob.size)
        ) {
          resolve({
            blob: file,
            fileName: file.name,
            mimeType: file.type,
            width: origW,
            height: origH,
          });
          return;
        }

        if (!outBlob) {
          resolve({
            blob: file,
            fileName: file.name,
            mimeType: file.type || "image/jpeg",
            width: origW,
            height: origH,
          });
          return;
        }

        const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
        resolve({
          blob: outBlob,
          fileName: `${baseName}.${outExt}`,
          mimeType: outMime,
          width: targetW,
          height: targetH,
        });
      })();
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, fileName: file.name, mimeType: file.type || "image/jpeg" });
    };
    img.src = objectUrl;
  });
}

export async function uploadCompressedMedia(
  file: File,
  opts: { tag: MediaTag; alt?: string },
): Promise<MediaAssetItem> {
  const compressed = await compressImageFile(file, 1600);
  const fd = new FormData();
  fd.append("file", compressed.blob, compressed.fileName);
  fd.append("tag", opts.tag);
  if (opts.alt?.trim()) fd.append("alt", opts.alt.trim());
  if (compressed.width) fd.append("width", String(compressed.width));
  if (compressed.height) fd.append("height", String(compressed.height));

  const res = await fetch("/api/v1/admin/media", {
    method: "POST",
    credentials: "include",
    body: fd,
  });
  const data = (await res.json().catch(() => ({}))) as {
    media?: MediaAssetItem;
    error?: string;
  };
  if (!res.ok || !data.media) {
    throw new Error(data.error ?? `Upload failed (${res.status})`);
  }
  return data.media;
}

const TAG_LABELS: Record<MediaTag, string> = {
  events: "Events",
  emails: "Emails",
  general: "General",
};

export function MediaPickerModal(props: {
  open: boolean;
  defaultTag?: MediaTag;
  title?: string;
  alreadySelectedIds?: Set<string>;
  onClose: () => void;
  onSelect: (asset: MediaAssetItem) => void;
}) {
  const { open, defaultTag = "events", title = "Choose or Upload Image", alreadySelectedIds, onClose, onSelect } = props;
  const [items, setItems] = useState<MediaAssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [filterTag, setFilterTag] = useState<"all" | MediaTag>("all");
  const [search, setSearch] = useState("");
  const [uploadAlt, setUploadAlt] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch<{ items: MediaAssetItem[] }>("/api/v1/admin/media");
      setItems(res.items ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError("");
    try {
      const file = files[0];
      const created = await uploadCompressedMedia(file, {
        tag: defaultTag,
        alt: uploadAlt.trim() || file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
      });
      setUploadAlt("");
      setItems((prev) => [created, ...prev]);
      onSelect(created);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((m) => {
      if (filterTag !== "all" && m.tag !== filterTag) return false;
      if (q && !m.fileName.toLowerCase().includes(q) && !m.alt.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, filterTag, search]);

  if (!open) return null;

  return (
    <div
      className="modal-bg"
      style={{ zIndex: 65 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div
        className="modal-panel"
        style={{ maxWidth: 780, width: "95vw", maxHeight: "88vh", overflowY: "auto" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button type="button" className="btn btn-outline" style={{ padding: "5px 11px", fontSize: 13 }} onClick={onClose} disabled={uploading}>
            Close
          </button>
        </div>

        {/* Direct upload bar */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
          style={{
            border: `2px dashed ${dragOver ? "#0284c7" : "#cbd5e1"}`,
            background: dragOver ? "#f0f9ff" : "#f8fafc",
            borderRadius: 10,
            padding: 14,
            marginBottom: 14,
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ flex: "1 1 220px" }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Upload a new image</div>
            <div className="muted" style={{ fontSize: 12 }}>
              Drag &amp; drop or choose a JPEG, PNG, WebP, or GIF (auto-resized to &le;1600px).
            </div>
          </div>
          <input
            className="input"
            style={{ width: 200, fontSize: 13 }}
            placeholder="Alt text / caption (optional)"
            value={uploadAlt}
            onChange={(e) => setUploadAlt(e.target.value)}
            disabled={uploading}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            style={{ display: "none" }}
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <button
            type="button"
            className="btn"
            style={{ padding: "7px 13px", fontSize: 13 }}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? "Uploading..." : "Upload & Select"}
          </button>
        </div>

        {error && (
          <div className="alert-err" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        {/* Filter bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <div className="subtabs">
            {(["all", "events", "emails", "general"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`subtab ${filterTag === t ? "active" : ""}`}
                onClick={() => setFilterTag(t)}
              >
                {t === "all" ? `All (${items.length})` : TAG_LABELS[t]}
              </button>
            ))}
          </div>
          <input
            className="input"
            style={{ width: 220, fontSize: 13 }}
            placeholder="Search images..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <p className="muted">Loading media library...</p>
        ) : filtered.length === 0 ? (
          <p className="muted" style={{ textAlign: "center", padding: "24px 0" }}>
            No images found yet. Upload one above to add it to your club&apos;s Media Library.
          </p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
              gap: 10,
            }}
          >
            {filtered.map((asset) => {
              const selected = alreadySelectedIds?.has(asset.id);
              return (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onSelect(asset)}
                  style={{
                    textAlign: "left",
                    padding: 6,
                    borderRadius: 10,
                    border: selected ? "2px solid #0284c7" : "1px solid #e2e8f0",
                    background: selected ? "#f0f9ff" : "#fff",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <img
                    src={asset.url}
                    alt={asset.alt || asset.fileName}
                    style={{
                      width: "100%",
                      height: 104,
                      objectFit: "cover",
                      borderRadius: 6,
                      background: "#f8fafc",
                    }}
                  />
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#0f172a",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                    title={asset.alt || asset.fileName}
                  >
                    {asset.alt || asset.fileName}
                  </div>
                  <div className="muted" style={{ fontSize: 11, display: "flex", justifyContent: "space-between" }}>
                    <span>{TAG_LABELS[asset.tag]}</span>
                    <span>{formatBytes(asset.sizeBytes)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminMediaTab(props: { onNotify?: (msg: string) => void }) {
  const { onNotify } = props;
  const [items, setItems] = useState<MediaAssetItem[]>([]);
  const [storageDriver, setStorageDriver] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [uploadTag, setUploadTag] = useState<MediaTag>("events");
  const [uploadAlt, setUploadAlt] = useState("");
  const [filterTag, setFilterTag] = useState<"all" | MediaTag>("all");
  const [search, setSearch] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAlt, setEditAlt] = useState("");
  const [editTag, setEditTag] = useState<MediaTag>("general");
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch<{ items: MediaAssetItem[]; storageProvider?: string }>(
        "/api/v1/admin/media",
      );
      setItems(res.items ?? []);
      setStorageDriver(res.storageProvider ?? "");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError("");
    const uploaded: MediaAssetItem[] = [];
    try {
      for (const file of Array.from(files)) {
        const created = await uploadCompressedMedia(file, {
          tag: uploadTag,
          alt:
            files.length === 1 && uploadAlt.trim()
              ? uploadAlt.trim()
              : file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
        });
        uploaded.push(created);
      }
      setUploadAlt("");
      setItems((prev) => [...uploaded.reverse(), ...prev]);
      onNotify?.(
        uploaded.length === 1
          ? `Uploaded "${uploaded[0].fileName}" to Media Library.`
          : `Uploaded ${uploaded.length} images to Media Library.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleCopyUrl = async (asset: MediaAssetItem) => {
    const fullUrl = `${window.location.origin}${asset.url}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(asset.id);
      onNotify?.("Copied image URL to clipboard.");
      window.setTimeout(() => setCopiedId((cur) => (cur === asset.id ? null : cur)), 1800);
    } catch {
      window.prompt("Copy image URL:", fullUrl);
    }
  };

  const startEdit = (asset: MediaAssetItem) => {
    setEditingId(asset.id);
    setEditAlt(asset.alt);
    setEditTag(asset.tag);
  };

  const saveEdit = async (id: string) => {
    setSavingEdit(true);
    setError("");
    try {
      const res = await apiFetch<{ media: MediaAssetItem }>(`/api/v1/admin/media/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ alt: editAlt.trim(), tag: editTag }),
      });
      setItems((prev) => prev.map((m) => (m.id === id ? { ...m, ...res.media } : m)));
      setEditingId(null);
      onNotify?.("Updated image details.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (asset: MediaAssetItem) => {
    let force = false;
    if (asset.usedByEventCount > 0) {
      const titles = asset.usedByEventTitles.slice(0, 4).join(", ");
      const ok = window.confirm(
        `This image is currently attached to ${asset.usedByEventCount} event(s)${titles ? ` (${titles})` : ""}.\n\nDeleting it will remove it from those events too. Continue?`,
      );
      if (!ok) return;
      force = true;
    } else {
      const ok = window.confirm(`Delete "${asset.alt || asset.fileName}" from the Media Library?`);
      if (!ok) return;
    }

    setBusyDeleteId(asset.id);
    setError("");
    try {
      await apiFetch(`/api/v1/admin/media/${asset.id}${force ? "?force=true" : ""}`, {
        method: "DELETE",
      });
      setItems((prev) => prev.filter((m) => m.id !== asset.id));
      onNotify?.(`Deleted "${asset.fileName}".`);
    } catch (err) {
      const msg = (err as Error).message;
      if (!force && msg.toLowerCase().includes("attached to")) {
        const ok = window.confirm(`${msg}\n\nDelete anyway and detach it from those events?`);
        if (ok) {
          try {
            await apiFetch(`/api/v1/admin/media/${asset.id}?force=true`, { method: "DELETE" });
            setItems((prev) => prev.filter((m) => m.id !== asset.id));
            onNotify?.(`Deleted "${asset.fileName}".`);
          } catch (e2) {
            setError((e2 as Error).message);
          }
        }
      } else {
        setError(msg);
      }
    } finally {
      setBusyDeleteId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((m) => {
      if (filterTag !== "all" && m.tag !== filterTag) return false;
      if (q && !m.fileName.toLowerCase().includes(q) && !m.alt.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, filterTag, search]);

  const totalBytes = useMemo(() => items.reduce((sum, m) => sum + (m.sizeBytes || 0), 0), [items]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
          <div>
            <h3 style={{ margin: 0 }}>Media Library</h3>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
              Upload photos, route maps, flyers, and email graphics once, then attach them to events or newsletters.
            </p>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            {items.length} file{items.length === 1 ? "" : "s"} &middot; {formatBytes(totalBytes)}
            {storageDriver ? ` · Storage: ${storageDriver.toUpperCase()}` : ""}
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
          style={{
            border: `2px dashed ${dragOver ? "#0284c7" : "#cbd5e1"}`,
            background: dragOver ? "#f0f9ff" : "#f8fafc",
            borderRadius: 12,
            padding: 18,
            display: "grid",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Drop images here or choose files</div>
              <div className="muted" style={{ fontSize: 13 }}>
                JPEG, PNG, WebP, or GIF up to 3 MB. Large photos are automatically resized to &le;1600px before upload.
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <select
                className="select"
                style={{ width: 150 }}
                value={uploadTag}
                onChange={(e) => setUploadTag(e.target.value as MediaTag)}
                disabled={uploading}
                aria-label="Media category"
              >
                <option value="events">Tag: Events</option>
                <option value="emails">Tag: Emails</option>
                <option value="general">Tag: General</option>
              </select>
              <input
                className="input"
                style={{ width: 220 }}
                placeholder="Alt text / caption (optional)"
                value={uploadAlt}
                onChange={(e) => setUploadAlt(e.target.value)}
                disabled={uploading}
              />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif"
                style={{ display: "none" }}
                onChange={(e) => void handleFiles(e.target.files)}
              />
              <button
                type="button"
                className="btn"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? "Uploading..." : "Upload Image"}
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="alert-err" style={{ marginTop: 12 }}>
            {error}
          </div>
        )}
      </div>

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
          <div className="subtabs">
            {(["all", "events", "emails", "general"] as const).map((t) => {
              const count = t === "all" ? items.length : items.filter((m) => m.tag === t).length;
              return (
                <button
                  key={t}
                  type="button"
                  className={`subtab ${filterTag === t ? "active" : ""}`}
                  onClick={() => setFilterTag(t)}
                >
                  {t === "all" ? `All (${count})` : `${TAG_LABELS[t]} (${count})`}
                </button>
              );
            })}
          </div>
          <input
            className="input"
            style={{ width: 240 }}
            placeholder="Search filename or alt text..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <p className="muted">Loading media assets...</p>
        ) : filtered.length === 0 ? (
          <p className="muted" style={{ textAlign: "center", padding: "28px 0" }}>
            {items.length === 0
              ? "No images uploaded yet. Drop a route map, flyer, or club photo above to get started."
              : "No images match your current filter."}
          </p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))",
              gap: 14,
            }}
          >
            {filtered.map((asset) => {
              const isEditing = editingId === asset.id;
              return (
                <div
                  key={asset.id}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 12,
                    overflow: "hidden",
                    background: "#fff",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <a
                    href={asset.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ display: "block", background: "#f8fafc" }}
                  >
                    <img
                      src={asset.url}
                      alt={asset.alt || asset.fileName}
                      style={{
                        width: "100%",
                        height: 150,
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </a>

                  <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                    {isEditing ? (
                      <div style={{ display: "grid", gap: 6 }}>
                        <input
                          className="input"
                          value={editAlt}
                          onChange={(e) => setEditAlt(e.target.value)}
                          placeholder="Alt text / caption"
                          style={{ fontSize: 13 }}
                        />
                        <select
                          className="select"
                          value={editTag}
                          onChange={(e) => setEditTag(e.target.value as MediaTag)}
                          style={{ fontSize: 13 }}
                        >
                          <option value="events">Events</option>
                          <option value="emails">Emails</option>
                          <option value="general">General</option>
                        </select>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            disabled={savingEdit}
                            onClick={() => void saveEdit(asset.id)}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            disabled={savingEdit}
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 14,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                          title={asset.alt || asset.fileName}
                        >
                          {asset.alt || asset.fileName}
                        </div>
                        <div
                          className="muted"
                          style={{
                            fontSize: 12,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                          title={asset.fileName}
                        >
                          {asset.fileName}
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <span className="badge badge-slate">{TAG_LABELS[asset.tag]}</span>
                          <span className="muted" style={{ fontSize: 11 }}>
                            {asset.width && asset.height ? `${asset.width}×${asset.height} · ` : ""}
                            {formatBytes(asset.sizeBytes)}
                          </span>
                        </div>
                        {asset.usedByEventCount > 0 && (
                          <div
                            style={{
                              fontSize: 11,
                              color: "#0369a1",
                              background: "#f0f9ff",
                              border: "1px solid #bae6fd",
                              borderRadius: 6,
                              padding: "3px 7px",
                            }}
                            title={asset.usedByEventTitles.join(", ")}
                          >
                            Used by {asset.usedByEventCount} event{asset.usedByEventCount === 1 ? "" : "s"}
                          </div>
                        )}
                      </>
                    )}

                    {!isEditing && (
                      <div
                        style={{
                          marginTop: "auto",
                          paddingTop: 6,
                          display: "flex",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "5px 10px", fontSize: 12 }}
                          onClick={() => void handleCopyUrl(asset)}
                        >
                          {copiedId === asset.id ? "Copied!" : "Copy URL"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "5px 10px", fontSize: 12 }}
                          onClick={() => startEdit(asset)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "5px 10px", fontSize: 12, color: "#b91c1c" }}
                          disabled={busyDeleteId === asset.id}
                          onClick={() => void handleDelete(asset)}
                        >
                          {busyDeleteId === asset.id ? "..." : "Delete"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
