-- Milestone 5: Public REST API Keys, Outgoing n8n Webhooks & Delivery Logs

-- 1. Workspace API Keys (SHA-256 hashed; SERVER-ONLY table revoked from anon & authenticated)
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['read', 'write']::text[],
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists api_keys_workspace_idx
  on public.api_keys(workspace_id, created_at desc);

-- 2. Outgoing n8n Webhook Subscriptions (SERVER-ONLY table: contains encrypted signing secret)
create table if not exists public.webhook_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null default 'n8n Workflow',
  target_url text not null check (target_url ~ '^https?://'),
  events text[] not null default '{}'::text[],
  signing_secret_enc bytea not null,
  enabled boolean not null default true,
  consecutive_failures integer not null default 0,
  last_delivered_at timestamptz,
  last_status_code integer,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists webhook_subscriptions_workspace_enabled_idx
  on public.webhook_subscriptions(workspace_id, enabled);

-- 3. Outgoing Webhook Delivery Audit Log
create table if not exists public.webhook_deliveries (
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  subscription_id uuid not null references public.webhook_subscriptions(id) on delete cascade,
  event_type text not null,
  status_code integer,
  success boolean not null default false,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists webhook_deliveries_workspace_idx
  on public.webhook_deliveries(workspace_id, created_at desc);

-- ============================================================================
-- Enable RLS & Physically Isolate API Key Hashes and Webhook Signing Secrets
-- ============================================================================

alter table public.api_keys enable row level security;
alter table public.webhook_subscriptions enable row level security;
alter table public.webhook_deliveries enable row level security;

revoke all on table public.api_keys from anon, authenticated;
revoke all on table public.webhook_subscriptions from anon, authenticated;

create policy "webhook_deliveries_select_admin"
  on public.webhook_deliveries for select to authenticated
  using (app_private.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- Extend nightly 500 MB DB retention pruner with 14-day webhook_deliveries cleanup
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

  delete from public.webhook_deliveries
  where created_at < now() - interval '14 days';
end;
$$;

revoke all on function app_private.prune_historical_data() from public;
