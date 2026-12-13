-- Migration 0010: Optional event-specific waiver requirement for all attendees (including club members)
ALTER TABLE events ADD COLUMN require_event_waiver INTEGER NOT NULL DEFAULT 0;
