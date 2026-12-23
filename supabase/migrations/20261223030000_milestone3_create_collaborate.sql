-- Milestone 3: Create (Ideas Kanban + Postgres Full-Text Search) & Collaborate (Approvals, Notes, Activity Audit)

do $$ begin
  create type public.idea_column as enum ('backlog', 'writing', 'ready');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.approval_decision as enum ('pending', 'approved', 'changes_requested');
exception when duplicate_object then null;
end $$;

-- Immutable helper so tags text[] can participate in a STORED generated tsvector column
create or replace function app_private.tags_to_tsvector_text(arr text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_to_string(arr, ' '), '');
$$;

-- 1. Content Ideas (Kanban + Full-Text Search)
create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 1 and 160),
  notes text not null default '',
  content_json jsonb not null default '{}'::jsonb,
  tags text[] not null default '{}'::text[],
  column_status public.idea_column not null default 'backlog',
  position integer not null default 0,
  converted_post_id uuid references public.posts(id) on delete set null,
  fts tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(notes, '')), 'B') ||
    setweight(to_tsvector('english', app_private.tags_to_tsvector_text(tags)), 'A')
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ideas_workspace_column_idx
  on public.ideas(workspace_id, column_status, position asc);

create index if not exists ideas_fts_gin_idx
  on public.ideas using gin(fts);

-- Add Full-Text Search generated vector + GIN index to posts as well
alter table public.posts
  add column if not exists fts tsvector generated always as (
    to_tsvector('english', coalesce(master_body, ''))
  ) stored;

create index if not exists posts_fts_gin_idx
  on public.posts using gin(fts);

-- 2. Post Approval Requests
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  reviewed_by uuid references public.profiles(id) on delete set null,
  decision public.approval_decision not null default 'pending',
  requested_schedule_at timestamptz,
  requested_is_queued_slot boolean not null default false,
  feedback_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists approvals_workspace_decision_idx
  on public.approvals(workspace_id, decision, created_at desc);

create index if not exists approvals_post_idx
  on public.approvals(post_id, created_at desc);

-- 3. Internal Team Discussion Notes per Post
create table if not exists public.post_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists post_notes_post_idx
  on public.post_notes(post_id, created_at asc);

-- 4. Post Activity Audit Log
create table if not exists public.post_activity_logs (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists post_activity_logs_post_idx
  on public.post_activity_logs(post_id, created_at desc);

-- ============================================================================
-- Enable Row-Level Security (Double-Enforced RBAC)
-- ============================================================================

alter table public.ideas enable row level security;
alter table public.approvals enable row level security;
alter table public.post_notes enable row level security;
alter table public.post_activity_logs enable row level security;

-- Ideas RLS
create policy "ideas_select_member"
  on public.ideas for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "ideas_insert_contributor"
  on public.ideas for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

create policy "ideas_update_contributor"
  on public.ideas for update to authenticated
  using (
    app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  )
  with check (
    app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

create policy "ideas_delete_contributor"
  on public.ideas for delete to authenticated
  using (
    app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

-- Approvals RLS (Contributors+ can submit pending requests; ONLY Owner/Admin can decide!)
create policy "approvals_select_member"
  on public.approvals for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "approvals_insert_contributor"
  on public.approvals for insert to authenticated
  with check (
    requested_by = (select auth.uid())
    and decision = 'pending'
    and app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

create policy "approvals_update_approver_only"
  on public.approvals for update to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]))
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- Post Notes RLS
create policy "post_notes_select_member"
  on public.post_notes for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "post_notes_insert_contributor"
  on public.post_notes for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

-- Post Activity Logs RLS (read-only via client; written by Server Actions)
create policy "post_activity_logs_select_member"
  on public.post_activity_logs for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

-- Enable Supabase Realtime on ideas and approvals for live team collaboration
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.ideas;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.approvals;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- Extend 500MB DB retention pruner with post_activity_logs > 90d
create or replace function app_private.prune_historical_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.jobs
  where (status in ('completed', 'cancelled') and updated_at < now() - interval '3 days')
     or (status = 'failed' and updated_at < now() - interval '14 days');

  delete from public.rate_limits
  where updated_at < now() - interval '24 hours';

  delete from public.workspace_invitations
  where accepted_at is null and expires_at < now() - interval '30 days';

  delete from public.oauth_pending_sessions
  where expires_at < now() - interval '1 hour';

  delete from public.publish_attempts
  where created_at < now() - interval '30 days';

  delete from public.stripe_webhook_events
  where processed_at < now() - interval '30 days';

  delete from public.post_activity_logs
  where created_at < now() - interval '90 days';
end;
$$;

revoke all on function app_private.prune_historical_data() from public;
