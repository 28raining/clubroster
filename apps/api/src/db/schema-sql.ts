export const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS member_types (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_cents INTEGER NOT NULL DEFAULT 0,
    billing_interval TEXT NOT NULL DEFAULT 'year',
    fixed_expires_at INTEGER,
    available_from INTEGER,
    available_until INTEGER,
    stripe_price_id TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    phone TEXT,
    gender TEXT,
    role TEXT NOT NULL DEFAULT 'member',
    directory_opt_in INTEGER NOT NULL DEFAULT 1,
    email_bounced INTEGER NOT NULL DEFAULT 0,
    email_bounce_reason TEXT,
    email_unsubscribed INTEGER NOT NULL DEFAULT 0,
    email_unsubscribe_token TEXT UNIQUE,
    custom_fields TEXT NOT NULL DEFAULT '{}',
    stripe_customer_id TEXT,
    calendar_token TEXT UNIQUE,
    last_login_at INTEGER,
    deleted_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS users_role_idx ON users(role)`,
  `CREATE INDEX IF NOT EXISTS users_deleted_at_idx ON users(deleted_at)`,

  `CREATE TABLE IF NOT EXISTS memberships (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    member_type_id TEXT REFERENCES member_types(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    starts_at INTEGER,
    expires_at INTEGER,
    stripe_subscription_id TEXT,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS memberships_status_idx ON memberships(status)`,

  `CREATE TABLE IF NOT EXISTS waiver_acceptances (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    waiver_version TEXT NOT NULL,
    accepted_at INTEGER NOT NULL,
    ip_address TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS waiver_user_idx ON waiver_acceptances(user_id)`,

  `CREATE TABLE IF NOT EXISTS auth_tokens (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    code_hash TEXT NOT NULL,
    redirect_to TEXT,
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS auth_tokens_email_idx ON auth_tokens(email)`,

  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`,

  `CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    last_used_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    workout_notes TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'swim',
    location TEXT NOT NULL,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    capacity INTEGER,
    price_cents INTEGER NOT NULL DEFAULT 0,
    guest_price_cents INTEGER,
    allow_member_guests INTEGER NOT NULL DEFAULT 0,
    max_guests_per_member INTEGER,
    activities TEXT NOT NULL DEFAULT '[]',
    allow_multiple_activities INTEGER NOT NULL DEFAULT 0,
    membership_required INTEGER NOT NULL DEFAULT 1,
    require_event_waiver INTEGER NOT NULL DEFAULT 0,
    guest_waiver_text TEXT,
    guest_waiver_file_name TEXT,
    guest_waiver_file_data TEXT,
    coach_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    series_id TEXT,
    slack_posted_at INTEGER,
    slack_auto_post_hours_before INTEGER,
    canceled_at INTEGER,
    cancel_reason TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS events_starts_at_idx ON events(starts_at)`,
  `CREATE INDEX IF NOT EXISTS events_series_idx ON events(series_id)`,

  `CREATE TABLE IF NOT EXISTS event_registrations (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    invited_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    guest_name TEXT,
    guest_email TEXT,
    activity_id TEXT,
    activity_name TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed',
    checked_in_at INTEGER,
    checked_in_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    added_by_coach_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    guest_waiver_signed INTEGER NOT NULL DEFAULT 0,
    guest_waiver_accepted_at INTEGER,
    guest_waiver_ip TEXT,
    guest_waiver_token TEXT UNIQUE,
    payment_status TEXT NOT NULL DEFAULT 'free',
    stripe_checkout_session_id TEXT,
    notes TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS event_regs_event_idx ON event_registrations(event_id)`,
  `CREATE INDEX IF NOT EXISTS event_regs_user_idx ON event_registrations(user_id)`,
  `CREATE INDEX IF NOT EXISTS event_regs_invited_by_idx ON event_registrations(invited_by_user_id)`,

  `CREATE TABLE IF NOT EXISTS mailing_lists (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    default_subscribed INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS mailing_list_subscriptions (
    id TEXT PRIMARY KEY,
    mailing_list_id TEXT NOT NULL REFERENCES mailing_lists(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subscribed INTEGER NOT NULL DEFAULT 1,
    unsubscribe_token TEXT NOT NULL UNIQUE,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS mls_list_user_uidx ON mailing_list_subscriptions(mailing_list_id, user_id)`,

  `CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    body_markdown TEXT NOT NULL,
    body_html TEXT NOT NULL,
    audience_type TEXT NOT NULL DEFAULT 'all_active',
    status TEXT NOT NULL DEFAULT 'sent',
    scheduled_for INTEGER,
    mailing_list_id TEXT REFERENCES mailing_lists(id) ON DELETE SET NULL,
    event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
    event_activity_id TEXT,
    member_type_slug TEXT,
    club_role_slug TEXT,
    expiring_within_days INTEGER,
    is_public_archive INTEGER NOT NULL DEFAULT 1,
    include_unsubscribed INTEGER NOT NULL DEFAULT 0,
    sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    recipient_count INTEGER NOT NULL DEFAULT 0,
    sent_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS announcements_sent_at_idx ON announcements(sent_at)`,

  `CREATE TABLE IF NOT EXISTS email_deliveries (
    id TEXT PRIMARY KEY,
    announcement_id TEXT REFERENCES announcements(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    provider_message_id TEXT,
    error TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS email_deliveries_ann_idx ON email_deliveries(announcement_id)`,

  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    status TEXT NOT NULL DEFAULT 'pending',
    stripe_session_id TEXT,
    stripe_payment_intent_id TEXT,
    description TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS transactions_user_idx ON transactions(user_id)`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at)`,

  `CREATE TABLE IF NOT EXISTS club_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS dev_emails (
    id TEXT PRIMARY KEY,
    to_address TEXT NOT NULL,
    subject TEXT NOT NULL,
    html TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS dev_emails_created_idx ON dev_emails(created_at)`,

  `CREATE TABLE IF NOT EXISTS passkey_credentials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    device_type TEXT NOT NULL DEFAULT 'singleDevice',
    backed_up INTEGER NOT NULL DEFAULT 0,
    transports TEXT NOT NULL DEFAULT '[]',
    device_name TEXT NOT NULL DEFAULT 'Passkey',
    last_used_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS passkey_creds_user_idx ON passkey_credentials(user_id)`,

  `CREATE TABLE IF NOT EXISTS webauthn_challenges (
    id TEXT PRIMARY KEY,
    challenge TEXT NOT NULL UNIQUE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS webauthn_challenges_exp_idx ON webauthn_challenges(expires_at)`,

  `CREATE TABLE IF NOT EXISTS club_roles (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_public INTEGER NOT NULL DEFAULT 1,
    show_in_contact INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS club_roles_sort_idx ON club_roles(sort_order)`,

  `CREATE TABLE IF NOT EXISTS club_role_assignments (
    id TEXT PRIMARY KEY,
    role_id TEXT NOT NULL REFERENCES club_roles(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS club_role_assign_uidx ON club_role_assignments(role_id, user_id)`,
  `CREATE INDEX IF NOT EXISTS club_role_assign_user_idx ON club_role_assignments(user_id)`,

  `CREATE TABLE IF NOT EXISTS oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL DEFAULT '[]',
    grant_types TEXT NOT NULL DEFAULT '["authorization_code","refresh_token"]',
    response_types TEXT NOT NULL DEFAULT '["code"]',
    token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
    scope TEXT NOT NULL DEFAULT 'mcp:tools',
    created_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS oauth_auth_codes (
    code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    redirect_uri TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'mcp:tools',
    resource TEXT,
    code_challenge TEXT NOT NULL,
    code_challenge_method TEXT NOT NULL DEFAULT 'S256',
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS oauth_auth_codes_exp_idx ON oauth_auth_codes(expires_at)`,

  `CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL DEFAULT 'mcp:tools',
    resource TEXT,
    expires_at INTEGER NOT NULL,
    last_used_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_user_idx ON oauth_refresh_tokens(user_id)`,
  `CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_client_idx ON oauth_refresh_tokens(client_id)`,

  `CREATE TABLE IF NOT EXISTS renewal_reminder_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    milestone TEXT NOT NULL,
    sent_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS renewal_reminder_uidx ON renewal_reminder_logs(user_id, expires_at, milestone)`,
];

export const IDEMPOTENT_ALTER_STATEMENTS: string[] = [
  `ALTER TABLE member_types ADD COLUMN fixed_expires_at INTEGER`,
  `ALTER TABLE member_types ADD COLUMN available_from INTEGER`,
  `ALTER TABLE member_types ADD COLUMN available_until INTEGER`,
  `ALTER TABLE users ADD COLUMN calendar_token TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_calendar_token_uidx ON users(calendar_token)`,
  `ALTER TABLE events ADD COLUMN series_id TEXT`,
  `CREATE INDEX IF NOT EXISTS events_series_idx ON events(series_id)`,
  `ALTER TABLE events ADD COLUMN workout_notes TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE events ADD COLUMN slack_posted_at INTEGER`,
  `ALTER TABLE users ADD COLUMN deleted_at INTEGER`,
  `CREATE INDEX IF NOT EXISTS users_deleted_at_idx ON users(deleted_at)`,
  `ALTER TABLE events ADD COLUMN guest_waiver_text TEXT`,
  `ALTER TABLE events ADD COLUMN guest_waiver_file_name TEXT`,
  `ALTER TABLE events ADD COLUMN guest_waiver_file_data TEXT`,
  `ALTER TABLE events ADD COLUMN require_event_waiver INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE events ADD COLUMN slack_auto_post_hours_before INTEGER`,
  `ALTER TABLE event_registrations ADD COLUMN guest_waiver_accepted_at INTEGER`,
  `ALTER TABLE event_registrations ADD COLUMN guest_waiver_ip TEXT`,
  `ALTER TABLE announcements ADD COLUMN status TEXT NOT NULL DEFAULT 'sent'`,
  `ALTER TABLE announcements ADD COLUMN scheduled_for INTEGER`,
  `ALTER TABLE announcements ADD COLUMN member_type_slug TEXT`,
  `ALTER TABLE announcements ADD COLUMN club_role_slug TEXT`,
  `ALTER TABLE announcements ADD COLUMN expiring_within_days INTEGER`,
  `ALTER TABLE users ADD COLUMN email_unsubscribed INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE users ADD COLUMN email_unsubscribe_token TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unsub_token_uidx ON users(email_unsubscribe_token)`,
  `ALTER TABLE announcements ADD COLUMN include_unsubscribed INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE events ADD COLUMN cancel_reason TEXT`,
  `ALTER TABLE events ADD COLUMN guest_price_cents INTEGER`,
  `ALTER TABLE events ADD COLUMN allow_member_guests INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE events ADD COLUMN max_guests_per_member INTEGER`,
  `ALTER TABLE event_registrations ADD COLUMN invited_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE event_registrations ADD COLUMN guest_waiver_token TEXT`,
  `CREATE INDEX IF NOT EXISTS event_regs_invited_by_idx ON event_registrations(invited_by_user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS event_regs_guest_waiver_token_uidx ON event_registrations(guest_waiver_token)`,
  `ALTER TABLE users ADD COLUMN gender TEXT`,
  `ALTER TABLE users ADD COLUMN last_login_at INTEGER`,
  `ALTER TABLE events ADD COLUMN activities TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE events ADD COLUMN allow_multiple_activities INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE event_registrations ADD COLUMN activity_id TEXT`,
  `ALTER TABLE event_registrations ADD COLUMN activity_name TEXT`,
  `ALTER TABLE announcements ADD COLUMN event_activity_id TEXT`,
];
