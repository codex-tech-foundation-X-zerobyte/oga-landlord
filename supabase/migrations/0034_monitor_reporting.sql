-- Report new landlord sign-ups to the ADITH workspace Super Dashboard.
-- Only a count is sent (one signup event, idempotent by user id), never a
-- name, email or phone. The key lives in app.monitor_config, inserted by
-- hand after this migration; it is never in git. If the config row is
-- missing, reporting is silently off and sign-up is unaffected.

do $$ begin
  begin create extension if not exists pg_net; exception when others then null; end;
end $$;

create table app.monitor_config (
  id boolean primary key default true check (id),
  ingest_url text not null,
  monitor_key text not null
);
alter table app.monitor_config enable row level security;
revoke all on app.monitor_config from public, anon, authenticated;

create function app.report_landlord_signup() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_cfg app.monitor_config;
begin
  if new.role <> 'landlord' then return new; end if;
  select * into v_cfg from app.monitor_config;
  if not found then return new; end if;
  begin
    perform net.http_post(
      url := v_cfg.ingest_url,
      headers := jsonb_build_object('x-monitor-key', v_cfg.monitor_key, 'content-type', 'application/json'),
      body := jsonb_build_object('events', jsonb_build_array(
        jsonb_build_object('type', 'signup', 'id', 'signup-' || new.user_id::text, 'count', 1))),
      timeout_milliseconds := 3000);
  exception when others then
    null; -- reporting must never block a sign-up
  end;
  return new;
end $$;

create trigger profiles_report_signup after insert on public.profiles
  for each row execute function app.report_landlord_signup();
