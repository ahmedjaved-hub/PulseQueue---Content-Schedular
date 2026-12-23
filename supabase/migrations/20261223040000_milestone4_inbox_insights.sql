-- Milestone 4: Unified Community Inbox & Compact Postgres Insights (500 MB Budget Safe)

do $$ begin
  create type public.inbox_item_status as enum ('open', 'replied', 'done');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.inbox_sentiment_flag as enum ('neutral', 'question', 'negative');
exception when duplicate_object then null;
end $$;

-- 1. Unified Inbox Items (Comments & Threaded Replies)
create table if not exists public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  variant_id uuid references public.post_variants(id) on delete set null,
  external_id text not null,
  external_post_id text,
  thread_id text not null,
  parent_item_id uuid references public.inbox_items(id) on delete cascade,
  author_name text not null,
  author_handle text,
  author_avatar_url text,
  is_from_creator boolean not null default false,
  body text not null,
  status public.inbox_item_status not null default 'open',
  sentiment public.inbox_sentiment_flag not null default 'neutral',
  assignee_id uuid references public.profiles(id) on delete set null,
  external_created_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel_id, external_id)
);

create index if not exists inbox_items_workspace_status_idx
  on public.inbox_items(workspace_id, status, external_created_at desc);

create index if not exists inbox_items_thread_idx
  on public.inbox_items(workspace_id, thread_id, external_created_at asc);

create index if not exists inbox_items_assignee_idx
  on public.inbox_items(assignee_id) where status = 'open';

-- 2. Saved Quick Replies per Workspace
create table if not exists public.saved_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 80),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists saved_replies_workspace_idx
  on public.saved_replies(workspace_id, created_at desc);

-- 3. Compact Post Metric Snapshots (+1h, +24h, +7d, +30d)
create table if not exists public.metric_snapshots (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  variant_id uuid not null references public.post_variants(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  window_label text not null check (window_label in ('1h', '24h', '7d', '30d', 'latest')),
  impressions integer not null default 0,
  likes integer not null default 0,
  comments integer not null default 0,
  shares integer not null default 0,
  saves integer not null default 0,
  clicks integer not null default 0,
  captured_at timestamptz not null default now(),
  unique (variant_id, window_label)
);

create index if not exists metric_snapshots_workspace_captured_idx
  on public.metric_snapshots(workspace_id, captured_at desc);

-- 4. Daily Channel Rollup Stats
create table if not exists public.daily_channel_stats (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  stat_date date not null,
  followers integer not null default 0,
  impressions integer not null default 0,
  engagements integer not null default 0,
  posts_published integer not null default 0,
  created_at timestamptz not null default now(),
  unique (channel_id, stat_date)
);

create index if not exists daily_channel_stats_workspace_date_idx
  on public.daily_channel_stats(workspace_id, stat_date desc);

-- ============================================================================
-- Materialized Views in `app_private` (Materialized views bypass RLS in Postgres,
-- so keeping them in non-exposed `app_private` prevents any PostgREST tenant leak!)
-- ============================================================================

create materialized view if not exists app_private.mv_monthly_trends as
select
  d.workspace_id,
  d.channel_id,
  date_trunc('month', d.stat_date::timestamptz)::date as month_start,
  sum(d.impressions)::bigint as total_impressions,
  sum(d.engagements)::bigint as total_engagements,
  sum(d.posts_published)::bigint as total_posts
from public.daily_channel_stats d
group by d.workspace_id, d.channel_id, date_trunc('month', d.stat_date::timestamptz)::date;

create unique index if not exists mv_monthly_trends_uniq_idx
  on app_private.mv_monthly_trends(workspace_id, channel_id, month_start);

create materialized view if not exists app_private.mv_top_posts as
select distinct on (ms.variant_id)
  ms.workspace_id,
  ms.variant_id,
  ms.channel_id,
  ms.impressions,
  ms.likes,
  ms.comments,
  ms.shares,
  ms.saves,
  (ms.likes + ms.comments + ms.shares + ms.saves) as total_engagements,
  ms.captured_at
from public.metric_snapshots ms
order by ms.variant_id, ms.captured_at desc;

create unique index if not exists mv_top_posts_uniq_idx
  on app_private.mv_top_posts(variant_id);

create or replace function app_private.refresh_insights_materialized_views()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  refresh materialized view concurrently app_private.mv_monthly_trends;
  refresh materialized view concurrently app_private.mv_top_posts;
end;
$$;

revoke all on function app_private.refresh_insights_materialized_views() from public;

-- ============================================================================
-- Enable Row-Level Security
-- ============================================================================

alter table public.inbox_items enable row level security;
alter table public.saved_replies enable row level security;
alter table public.metric_snapshots enable row level security;
alter table public.daily_channel_stats enable row level security;

-- Inbox Items RLS (Viewers+ can read; Editors+ can reply/assign/update status)
create policy "inbox_items_select_member"
  on public.inbox_items for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "inbox_items_update_editor"
  on public.inbox_items for update to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]))
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]));

-- Saved Replies RLS
create policy "saved_replies_select_member"
  on public.saved_replies for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "saved_replies_write_editor"
  on public.saved_replies for all to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]))
  with check (app_private.has_workspace_role(workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]));

-- Metrics RLS (read-only for workspace members; written by server jobs)
create policy "metric_snapshots_select_member"
  on public.metric_snapshots for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

create policy "daily_channel_stats_select_member"
  on public.daily_channel_stats for select to authenticated
  using (app_private.user_workspace_role(workspace_id) is not null);

-- Enable Supabase Realtime on inbox_items
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.inbox_items;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- Schedule nightly MV refresh & extend 500 MB DB retention pruner (90-day inbox & raw snapshot cap)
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

  delete from public.inbox_items
  where created_at < now() - interval '90 days';

  delete from public.metric_snapshots
  where captured_at < now() - interval '90 days' and window_label in ('1h', '24h');
end;
$$;

revoke all on function app_private.prune_historical_data() from public;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'nightly-insights-mv-refresh',
      '0 3 * * *',
      'select app_private.refresh_insights_materialized_views();'
    );
  end if;
exception when others then
  null;
end $$;
