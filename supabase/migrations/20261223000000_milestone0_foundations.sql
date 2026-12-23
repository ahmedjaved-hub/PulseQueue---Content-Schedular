-- Milestone 0: Core Multi-Tenant Foundations, Strict RLS, Serverless Job Queue & 500MB Retention Guardrails

create extension if not exists pgcrypto with schema extensions;

-- Private schema for SECURITY DEFINER helpers and maintenance routines (never exposed via PostgREST)
create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

-- Domain Enums
do $$ begin
  create type public.workspace_role as enum ('owner', 'admin', 'editor', 'contributor', 'viewer');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.workspace_plan as enum ('free', 'pro', 'team');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.job_status as enum ('pending', 'running', 'completed', 'failed', 'cancelled');
exception when duplicate_object then null;
end $$;

-- 1. User Profiles (mirrors auth.users safely)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-populate profile row on Supabase Auth signup
create or replace function app_private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.email, ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'avatar_url', '')), '')
  )
  on conflict (id) do update
    set email = excluded.email,
        updated_at = now();
  return new;
end;
$$;

revoke all on function app_private.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app_private.handle_new_user();

-- 2. Workspaces
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 48),
  timezone text not null default 'UTC',
  plan public.workspace_plan not null default 'free',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspaces_created_by_idx on public.workspaces(created_by);

-- 3. Workspace Memberships
create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.workspace_role not null default 'viewer',
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists memberships_user_id_idx on public.memberships(user_id);
create index if not exists memberships_workspace_role_idx on public.memberships(workspace_id, role);

-- 4. Workspace Invitations
create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role public.workspace_role not null default 'editor',
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists workspace_invitations_workspace_idx on public.workspace_invitations(workspace_id);

-- 5. System Heartbeat (server-only clock liveness monitor)
create table if not exists public.system_heartbeat (
  id text primary key default 'primary' check (id = 'primary'),
  last_tick_at timestamptz not null default now(),
  last_tick_jobs_claimed integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.system_heartbeat (id, last_tick_at, last_tick_jobs_claimed)
values ('primary', now(), 0)
on conflict (id) do nothing;

-- 6. Serverless Job Queue (SKIP LOCKED + lease recovery + active dedupe)
create table if not exists public.jobs (
  id bigserial primary key,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  type text not null,
  platform text,
  payload jsonb not null default '{}'::jsonb,
  status public.job_status not null default 'pending',
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  locked_until timestamptz,
  dedupe_key text,
  last_error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists jobs_active_dedupe_idx
  on public.jobs(dedupe_key)
  where dedupe_key is not null and status in ('pending', 'running');

create index if not exists jobs_pending_due_idx
  on public.jobs(run_at asc)
  where status = 'pending';

create index if not exists jobs_expired_lease_idx
  on public.jobs(locked_until asc)
  where status = 'running';

create index if not exists jobs_workspace_status_idx
  on public.jobs(workspace_id, status, created_at desc);

-- 7. Rate Limits Counter Table (server-only sliding/fixed window buckets)
create table if not exists public.rate_limits (
  bucket_key text primary key,
  count integer not null default 0,
  window_starts_at timestamptz not null default now(),
  window_seconds integer not null default 60,
  updated_at timestamptz not null default now()
);

-- 8. Compliance Data Deletion Requests (Meta signed callback + user status lookup)
create table if not exists public.data_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  confirmation_code text not null unique,
  platform text not null,
  external_user_id text not null,
  status text not null default 'completed',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Private RLS Helper Functions (stored in app_private, checks auth.uid())
-- ============================================================================

create or replace function app_private.user_workspace_role(ws_id uuid)
returns public.workspace_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.memberships m
  where m.workspace_id = ws_id
    and m.user_id = (select auth.uid())
    and (select auth.uid()) is not null
  limit 1;
$$;

revoke all on function app_private.user_workspace_role(uuid) from public;
grant execute on function app_private.user_workspace_role(uuid) to authenticated;

create or replace function app_private.has_workspace_role(
  ws_id uuid,
  allowed_roles public.workspace_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app_private.user_workspace_role(ws_id) = any(allowed_roles), false);
$$;

revoke all on function app_private.has_workspace_role(uuid, public.workspace_role[]) from public;
grant execute on function app_private.has_workspace_role(uuid, public.workspace_role[]) to authenticated;

-- ============================================================================
-- Enable Row-Level Security on ALL public tables & lock down internal tables
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.memberships enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.system_heartbeat enable row level security;
alter table public.jobs enable row level security;
alter table public.rate_limits enable row level security;
alter table public.data_deletion_requests enable row level security;

-- Physically revoke client Data API access from internal server-only tables
revoke all on table public.system_heartbeat from anon, authenticated;
revoke all on table public.jobs from anon, authenticated;
revoke all on table public.rate_limits from anon, authenticated;
revoke all on table public.data_deletion_requests from anon, authenticated;

-- Profiles RLS
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.memberships my_m
      join public.memberships peer_m on peer_m.workspace_id = my_m.workspace_id
      where my_m.user_id = (select auth.uid())
        and peer_m.user_id = public.profiles.id
    )
  );

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Workspaces RLS
create policy "workspaces_select_member"
  on public.workspaces for select
  to authenticated
  using (app_private.user_workspace_role(id) is not null);

create policy "workspaces_insert_authenticated"
  on public.workspaces for insert
  to authenticated
  with check (created_by = (select auth.uid()));

create policy "workspaces_update_admin"
  on public.workspaces for update
  to authenticated
  using (app_private.has_workspace_role(id, array['owner', 'admin']::public.workspace_role[]))
  with check (app_private.has_workspace_role(id, array['owner', 'admin']::public.workspace_role[]));

create policy "workspaces_delete_owner"
  on public.workspaces for delete
  to authenticated
  using (app_private.has_workspace_role(id, array['owner']::public.workspace_role[]));

-- Memberships RLS
create policy "memberships_select_member"
  on public.memberships for select
  to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "memberships_insert_admin_or_founder"
  on public.memberships for insert
  to authenticated
  with check (
    app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])
    or (
      user_id = (select auth.uid())
      and role = 'owner'
      and exists (
        select 1 from public.workspaces w
        where w.id = workspace_id and w.created_by = (select auth.uid())
      )
    )
  );

create policy "memberships_update_admin"
  on public.memberships for update
  to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]))
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

create policy "memberships_delete_admin_or_self"
  on public.memberships for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    or app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])
  );

-- Workspace Invitations RLS
create policy "invitations_select_admin"
  on public.workspace_invitations for select
  to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

create policy "invitations_insert_admin"
  on public.workspace_invitations for insert
  to authenticated
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

create policy "invitations_delete_admin"
  on public.workspace_invitations for delete
  to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- ============================================================================
-- 500 MB Database Retention Pruner & Optional pg_cron Schedules
-- ============================================================================

create or replace function app_private.prune_historical_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Remove completed/cancelled jobs older than 3 days and failed jobs older than 14 days
  delete from public.jobs
  where (status in ('completed', 'cancelled') and updated_at < now() - interval '3 days')
     or (status = 'failed' and updated_at < now() - interval '14 days');

  -- Remove expired rate-limit windows older than 24 hours
  delete from public.rate_limits
  where updated_at < now() - interval '24 hours';

  -- Remove expired unaccepted workspace invitations older than 30 days
  delete from public.workspace_invitations
  where accepted_at is null and expires_at < now() - interval '30 days';
end;
$$;

revoke all on function app_private.prune_historical_data() from public;

-- Register nightly 03:15 UTC retention cron if pg_cron is available
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'nightly-db-retention',
      '15 3 * * *',
      'select app_private.prune_historical_data();'
    );
  end if;
exception when others then
  -- Safe fallback on local Postgres instances without pg_cron preloaded
  null;
end $$;
