-- Multi-activity events, member gender, and last login timestamp
ALTER TABLE users ADD COLUMN gender TEXT;
ALTER TABLE users ADD COLUMN last_login_at INTEGER;

ALTER TABLE events ADD COLUMN activities TEXT NOT NULL DEFAULT '[]';
ALTER TABLE events ADD COLUMN allow_multiple_activities INTEGER NOT NULL DEFAULT 0;

ALTER TABLE event_registrations ADD COLUMN activity_id TEXT;
ALTER TABLE event_registrations ADD COLUMN activity_name TEXT;

ALTER TABLE announcements ADD COLUMN event_activity_id TEXT;
