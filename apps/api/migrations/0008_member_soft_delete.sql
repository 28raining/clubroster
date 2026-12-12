-- ClubRoster 0008: Soft-delete support for club members

ALTER TABLE users ADD COLUMN deleted_at INTEGER;
CREATE INDEX IF NOT EXISTS users_deleted_at_idx ON users(deleted_at);
