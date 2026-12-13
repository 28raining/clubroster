-- Migration 0009: Event guest waivers and guest waiver acceptance audit metadata
ALTER TABLE events ADD COLUMN guest_waiver_text TEXT;
ALTER TABLE events ADD COLUMN guest_waiver_file_name TEXT;
ALTER TABLE events ADD COLUMN guest_waiver_file_data TEXT;

ALTER TABLE event_registrations ADD COLUMN guest_waiver_accepted_at INTEGER;
ALTER TABLE event_registrations ADD COLUMN guest_waiver_ip TEXT;
