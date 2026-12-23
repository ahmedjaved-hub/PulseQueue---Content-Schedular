-- Milestone 1: Publishing Domain Tables, Server-Only Credential Vault, Strict RLS & Realtime

do $$ begin
  create type public.social_platform as enum (
    'facebook',
    'instagram',
    'threads',
    'linkedin',
    'youtube',
    'sandbox'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.channel_status as enum ('active', 'reconnect_required', 'paused');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.post_variant_status as enum (
    'Draft',
    'InReview',
    'Scheduled',
    'Publishing',
    'Processing',
    'Published',
    'Retrying',
    'Failed'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.media_kind as enum ('image', 'video');
exception when duplicate_object then null;
end $$;

-- 1. Connected Social Channels (safe metadata; secrets live in channel_credentials)
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  platform public.social_platform not null,
  external_id text not null,
  display_name text not null,
  handle text,
  avatar_url text,
  status public.channel_status not null default 'active',
  timezone text not null default 'UTC',
  queue_paused boolean not null default false,
  token_expires_at timestamptz,
  next_poll_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, external_id)
);

create index if not exists channels_workspace_idx on public.channels(workspace_id);
create index if not exists channels_poll_due_idx on public.channels(next_poll_at) where status = 'active';

-- 2. Physically Isolated Channel Credentials (SERVER-ONLY: revoked from anon & authenticated)
create table if not exists public.channel_credentials (
  channel_id uuid primary key references public.channels(id) on delete cascade,
  access_token_enc bytea not null,
  refresh_token_enc bytea,
  scopes text[] not null default '{}'::text[],
  updated_at timestamptz not null default now()
);

-- 3. Short-Lived Two-Step OAuth Account Picker Sessions (SERVER-ONLY)
create table if not exists public.oauth_pending_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform public.social_platform not null,
  encrypted_payload bytea not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists oauth_pending_sessions_expires_idx on public.oauth_pending_sessions(expires_at);

-- 4. Weekly Posting Time Slots per Channel
create table if not exists public.posting_slots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  slot_time text not null check (slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (channel_id, day_of_week, slot_time)
);

create index if not exists posting_slots_channel_idx on public.posting_slots(channel_id);
create index if not exists posting_slots_workspace_idx on public.posting_slots(workspace_id);

-- 5. Media Assets (binaries stored in Cloudflare R2; metadata only in Postgres)
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  kind public.media_kind not null,
  r2_key text not null unique,
  thumbnail_r2_key text,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  width integer,
  height integer,
  duration_sec double precision,
  purged_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists media_assets_workspace_idx on public.media_assets(workspace_id, created_at desc);

-- 6. Posts (Master Intent)
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete restrict,
  master_body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists posts_workspace_idx on public.posts(workspace_id, created_at desc);

-- 7. Post <-> Media Attachment Join Table (ordered for carousels)
create table if not exists public.post_media (
  post_id uuid not null references public.posts(id) on delete cascade,
  media_id uuid not null references public.media_assets(id) on delete restrict,
  position smallint not null default 0,
  primary key (post_id, media_id)
);

create index if not exists post_media_media_idx on public.post_media(media_id);

-- 8. Per-Channel Post Variants (schedule, status, optimistic version lock, external IDs)
create table if not exists public.post_variants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  body text not null default '',
  options jsonb not null default '{}'::jsonb,
  status public.post_variant_status not null default 'Draft',
  scheduled_at timestamptz,
  published_at timestamptz,
  is_queued_slot boolean not null default false,
  external_post_id text,
  external_container_id text,
  last_error text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, channel_id)
);

create index if not exists post_variants_workspace_schedule_idx
  on public.post_variants(workspace_id, scheduled_at asc);

create index if not exists post_variants_channel_status_idx
  on public.post_variants(channel_id, status, scheduled_at asc);

-- 9. Publish Attempts Audit Trail
create table if not exists public.publish_attempts (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  variant_id uuid not null references public.post_variants(id) on delete cascade,
  attempt_number integer not null default 1,
  step text not null,
  outcome text not null,
  error_code text,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists publish_attempts_variant_idx
  on public.publish_attempts(variant_id, created_at desc);

-- ============================================================================
-- Enable RLS & Lock Down Server-Only Secret Tables
-- ============================================================================

alter table public.channels enable row level security;
alter table public.channel_credentials enable row level security;
alter table public.oauth_pending_sessions enable row level security;
alter table public.posting_slots enable row level security;
alter table public.media_assets enable row level security;
alter table public.posts enable row level security;
alter table public.post_media enable row level security;
alter table public.post_variants enable row level security;
alter table public.publish_attempts enable row level security;

revoke all on table public.channel_credentials from anon, authenticated;
revoke all on table public.oauth_pending_sessions from anon, authenticated;

-- Channels RLS
create policy "channels_select_member"
  on public.channels for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "channels_insert_admin"
  on public.channels for insert to authenticated
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

create policy "channels_update_admin"
  on public.channels for update to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]))
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

create policy "channels_delete_admin"
  on public.channels for delete to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- Posting Slots RLS
create policy "posting_slots_select_member"
  on public.posting_slots for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "posting_slots_write_editor"
  on public.posting_slots for all to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]))
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]));

-- Media Assets RLS
create policy "media_assets_select_member"
  on public.media_assets for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "media_assets_insert_contributor"
  on public.media_assets for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

create policy "media_assets_delete_editor"
  on public.media_assets for delete to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]));

-- Posts RLS
create policy "posts_select_member"
  on public.posts for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "posts_insert_contributor"
  on public.posts for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  );

create policy "posts_update_contributor"
  on public.posts for update to authenticated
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

create policy "posts_delete_editor"
  on public.posts for delete to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]));

-- Post Media RLS
create policy "post_media_select_member"
  on public.post_media for select to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id and app_private.user_workspace_role(p.workspace_id) is not null
    )
  );

create policy "post_media_write_contributor"
  on public.post_media for all to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and app_private.has_workspace_role(
          p.workspace_id,
          array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
        )
    )
  )
  with check (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and app_private.has_workspace_role(
          p.workspace_id,
          array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
        )
    )
  );

-- Post Variants RLS (Contributors can only write Draft / InReview; Editors+ can Schedule)
create policy "post_variants_select_member"
  on public.post_variants for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "post_variants_insert_role_checked"
  on public.post_variants for insert to authenticated
  with check (
    app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[])
    or (
      app_private.has_workspace_role(workspace_id, array['contributor']::public.workspace_role[])
      and status in ('Draft', 'InReview')
    )
  );

create policy "post_variants_update_role_checked"
  on public.post_variants for update to authenticated
  using (
    app_private.has_workspace_role(
      workspace_id,
      array['owner', 'admin', 'editor', 'contributor']::public.workspace_role[]
    )
  )
  with check (
    app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[])
    or (
      app_private.has_workspace_role(workspace_id, array['contributor']::public.workspace_role[])
      and status in ('Draft', 'InReview')
    )
  );

create policy "post_variants_delete_editor"
  on public.post_variants for delete to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]));

-- Publish Attempts RLS (read-only for workspace members)
create policy "publish_attempts_select_member"
  on public.publish_attempts for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

-- Enable Supabase Realtime on post_variants for live Calendar/Queue flips
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.post_variants;
  end if;
exception when duplicate_object then
  null;
end $$;

-- Extend nightly 500MB DB retention pruner with Milestone 1 tables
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
end;
$$;

revoke all on function app_private.prune_historical_data() from public;
