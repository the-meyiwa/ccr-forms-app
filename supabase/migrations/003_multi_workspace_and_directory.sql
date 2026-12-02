-- CCR Forms — Multi-Workspace & Public Directory Upgrade (Supabase PostgreSQL)

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS handle TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS affiliation TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS research_interests TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.auth_sessions
  ADD COLUMN IF NOT EXISTS active_workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL;

ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_handle ON public.users(handle) WHERE handle IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_public ON public.users(is_public, name);
CREATE INDEX IF NOT EXISTS idx_workspaces_public ON public.workspaces(is_public, name);

-- Public directory read access for discoverable workspaces, researchers, and published studies
CREATE POLICY workspaces_public_directory_read ON public.workspaces
  FOR SELECT TO anon, authenticated USING (is_public = TRUE);

CREATE POLICY projects_public_published_read ON public.projects
  FOR SELECT TO anon, authenticated USING (
    status = 'published' AND EXISTS (
      SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.is_public = TRUE
    )
  );
