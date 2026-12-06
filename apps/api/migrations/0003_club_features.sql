-- ClubRoster 0003: Fixed membership expiration dates and recurring event series

ALTER TABLE member_types ADD COLUMN fixed_expires_at INTEGER;

ALTER TABLE events ADD COLUMN series_id TEXT;
CREATE INDEX IF NOT EXISTS events_series_idx ON events(series_id);
