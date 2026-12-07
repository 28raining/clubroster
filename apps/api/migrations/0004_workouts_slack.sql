-- ClubRoster 0004: Coach workout notes and Slack posting metadata on events

ALTER TABLE events ADD COLUMN workout_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN slack_posted_at INTEGER;
