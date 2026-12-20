-- Event cancellation reason, separate guest pricing, and member-invited paid guests
ALTER TABLE events ADD COLUMN cancel_reason TEXT;
ALTER TABLE events ADD COLUMN guest_price_cents INTEGER;
ALTER TABLE events ADD COLUMN allow_member_guests INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN max_guests_per_member INTEGER;

ALTER TABLE event_registrations ADD COLUMN invited_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE event_registrations ADD COLUMN guest_waiver_token TEXT;
CREATE INDEX IF NOT EXISTS event_regs_invited_by_idx ON event_registrations(invited_by_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS event_regs_guest_waiver_token_uidx ON event_registrations(guest_waiver_token);
