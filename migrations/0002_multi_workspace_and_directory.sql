-- CCR Forms — Multi-Workspace & Public Directory Upgrade (Cloudflare D1 / SQLite)

ALTER TABLE users ADD COLUMN handle TEXT;
ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN affiliation TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN research_interests TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1;

ALTER TABLE auth_sessions ADD COLUMN active_workspace_id TEXT;

ALTER TABLE workspaces ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE workspaces ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_handle ON users(handle) WHERE handle IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_public ON users(is_public, name);
CREATE INDEX IF NOT EXISTS idx_workspaces_public ON workspaces(is_public, name);
