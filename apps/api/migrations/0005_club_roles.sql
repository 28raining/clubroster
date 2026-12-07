-- ClubRoster 0005: Custom club roles / board positions and member assignments

CREATE TABLE IF NOT EXISTS club_roles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_public INTEGER NOT NULL DEFAULT 1,
  show_in_contact INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS club_roles_sort_idx ON club_roles(sort_order);

CREATE TABLE IF NOT EXISTS club_role_assignments (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES club_roles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS club_role_assign_uidx ON club_role_assignments(role_id, user_id);
CREATE INDEX IF NOT EXISTS club_role_assign_user_idx ON club_role_assignments(user_id);
