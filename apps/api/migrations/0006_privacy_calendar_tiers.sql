-- ClubRoster 0006: Membership tier sale windows and per-member tokenized calendar feed

ALTER TABLE member_types ADD COLUMN available_from INTEGER;
ALTER TABLE member_types ADD COLUMN available_until INTEGER;

ALTER TABLE users ADD COLUMN calendar_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_calendar_token_uidx ON users(calendar_token);
