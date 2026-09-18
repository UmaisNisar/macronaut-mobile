-- ---------------------------------------------------------------------------
-- Push notifications for the phone app.
--
-- The phone books its own evening nudge (no server needed for "nothing
-- logged yet"). What only the server can send is what it alone knows at the
-- time: the week's review on Monday morning, and a protein heads-up on a
-- day that is being logged but running short. Those go through Expo's push
-- service to the tokens phones register here.
--
-- Additive only: a new table, a new function and a new cron job beside the
-- website's. Nothing the website reads or writes changes. Applied to the
-- shared project from this repository, not the website's migrations.
-- ---------------------------------------------------------------------------

create table if not exists public.phone_push_tokens (
  token          text primary key,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  platform       text not null check (platform in ('ios', 'android')),
  created_at     timestamptz not null default now(),
  -- What was last sent and when, so a job that runs twice sends once.
  last_sent_at   timestamptz,
  last_sent_kind text
);

create index if not exists phone_push_tokens_user_idx
  on public.phone_push_tokens (user_id);

alter table public.phone_push_tokens enable row level security;

do $$
begin
  execute 'drop policy if exists "own rows" on public.phone_push_tokens';
  execute 'create policy "own rows" on public.phone_push_tokens
             for all using (auth.uid() = user_id) with check (auth.uid() = user_id)';
end
$$;

-- Hourly, five past, the phone-push function decides who gets what. Its
-- address and secret live in private.settings beside the website's, set
-- separately and never committed.
create or replace function private.run_phone_push()
returns void
language plpgsql
security definer
set search_path = private, public, extensions
as $$
declare
  functions_url text;
  secret        text;
begin
  select value into functions_url from private.settings where key = 'functions_url';
  select value into secret        from private.settings where key = 'phone_push_secret';
  if functions_url is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := functions_url || '/phone-push',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function private.run_phone_push() from anon, authenticated;

do $$
begin
  perform cron.unschedule('macronaut-phone-push');
exception
  when others then null;
end
$$;

select cron.schedule(
  'macronaut-phone-push',
  '5 * * * *',
  $$select private.run_phone_push()$$
);
