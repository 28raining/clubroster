-- Migration 0011: Event Slack auto-post, announcement drafts/scheduling/segments, and renewal reminder logs
ALTER TABLE events ADD COLUMN slack_auto_post_hours_before INTEGER;

ALTER TABLE announcements ADD COLUMN status TEXT NOT NULL DEFAULT 'sent';
ALTER TABLE announcements ADD COLUMN scheduled_for INTEGER;
ALTER TABLE announcements ADD COLUMN member_type_slug TEXT;
ALTER TABLE announcements ADD COLUMN club_role_slug TEXT;
ALTER TABLE announcements ADD COLUMN expiring_within_days INTEGER;

CREATE TABLE IF NOT EXISTS renewal_reminder_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  milestone TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS renewal_reminder_uidx ON renewal_reminder_logs(user_id, expires_at, milestone);
