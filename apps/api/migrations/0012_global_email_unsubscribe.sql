-- Global email opt-out tracking + per-announcement override for critical notices
ALTER TABLE users ADD COLUMN email_unsubscribed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email_unsubscribe_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unsub_token_uidx ON users(email_unsubscribe_token);

ALTER TABLE announcements ADD COLUMN include_unsubscribed INTEGER NOT NULL DEFAULT 0;
