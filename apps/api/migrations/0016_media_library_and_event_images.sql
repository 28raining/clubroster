-- Media Library (lightweight metadata in D1; image binaries live in Cloudflare R2 / local disk)
CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  storage_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  alt TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT 'general',
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS media_assets_tag_idx ON media_assets(tag);
CREATE INDEX IF NOT EXISTS media_assets_created_idx ON media_assets(created_at);

-- Ordered list of attached images on events (stores lightweight { mediaId, url, alt } JSON references)
ALTER TABLE events ADD COLUMN images TEXT NOT NULL DEFAULT '[]';
