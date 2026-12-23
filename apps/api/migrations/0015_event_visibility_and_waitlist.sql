-- Per-event visibility and configurable waitlist with 24h offer-to-accept
ALTER TABLE events ADD COLUMN visibility TEXT NOT NULL DEFAULT 'details_members_only';
ALTER TABLE events ADD COLUMN max_waitlist INTEGER NOT NULL DEFAULT 0;

-- Preserve public visibility for existing guest-open events
UPDATE events SET visibility = 'public' WHERE membership_required = 0;

ALTER TABLE event_registrations ADD COLUMN waitlist_offer_token TEXT;
ALTER TABLE event_registrations ADD COLUMN waitlist_offered_at INTEGER;
ALTER TABLE event_registrations ADD COLUMN waitlist_offer_expires_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS event_regs_waitlist_token_uidx ON event_registrations(waitlist_offer_token);
