-- Milestone 2: Stripe Subscription Columns, Idempotent Webhook Log & Retention

alter table public.workspaces
  add column if not exists stripe_customer_id text unique,
  add column if not exists stripe_subscription_id text unique,
  add column if not exists subscription_status text not null default 'inactive',
  add column if not exists current_period_end timestamptz;

create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);

alter table public.stripe_webhook_events enable row level security;
revoke all on table public.stripe_webhook_events from anon, authenticated;

-- Extend nightly 500MB DB retention pruner with Stripe webhook idempotency log cleanup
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
end;
$$;

revoke all on function app_private.prune_historical_data() from public;
