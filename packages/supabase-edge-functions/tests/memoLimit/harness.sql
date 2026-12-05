-- Run only against an empty local PostgreSQL database (no Supabase needed).
-- 순서:
--   psql -v ON_ERROR_STOP=1 -d <db> -f tests/highlightMemo/harness.sql
--   psql -v ON_ERROR_STOP=1 -d <db> -f tests/memoLimit/harness.sql
--   psql -v ON_ERROR_STOP=1 -d <db> -f supabase/migrations/20261011120000_ensure_memo_for_highlight.sql
--   psql -v ON_ERROR_STOP=1 -d <db> -f supabase/migrations/20261011_add_highlight_memo_source.sql
--   psql -v ON_ERROR_STOP=1 -d <db> -f supabase/migrations/20261204090000_adopt_billing_schema.sql
--   sed '/^create extension/d' supabase/migrations/20261204100000_add_memo_limit_and_billing_cron.sql | psql -v ON_ERROR_STOP=1 -d <db>
--   psql -v ON_ERROR_STOP=1 -d <db> -f tests/memoLimit/memoLimit.test.sql
-- (pg_cron·pg_net은 로컬에 없어 아래 스텁으로 대신한다.)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end $$;

alter table auth.users add column created_at timestamptz not null default now();

create schema vault;
create table vault.secrets_stub (name text primary key, decrypted_secret text);
create view vault.decrypted_secrets as select name, decrypted_secret from vault.secrets_stub;

create schema cron;
create table cron.jobs_stub (jobname text primary key, schedule text, command text);
create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint
language sql as $$
  insert into cron.jobs_stub values (p_name, p_schedule, p_command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning 1::bigint;
$$;
create function cron.unschedule(p_name text) returns boolean
language plpgsql as $$
begin
  delete from cron.jobs_stub where jobname = p_name;
  if not found then raise exception 'could not find valid entry for job %', p_name; end if;
  return true;
end;
$$;

create schema net;
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer default 5000)
returns bigint language sql as $$ select 1::bigint $$;
