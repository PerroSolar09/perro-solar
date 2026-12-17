-- Apply a modest server-side checkout rate limit without introducing new secrets.
create schema if not exists private;

create table if not exists private.store_checkout_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists store_checkout_attempts_ip_created_idx
  on private.store_checkout_attempts (ip_hash, created_at desc);

alter table private.store_checkout_attempts enable row level security;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;
revoke all on table private.store_checkout_attempts from public, anon, authenticated, service_role;

create or replace function public.consume_store_checkout_attempt(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid rate limit key';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_ip_hash, 0));

  delete from private.store_checkout_attempts
  where created_at < now() - interval '24 hours';

  select count(*) into v_count
  from private.store_checkout_attempts
  where ip_hash = p_ip_hash
    and created_at >= now() - interval '10 minutes';

  if v_count >= 5 then
    return false;
  end if;

  insert into private.store_checkout_attempts(ip_hash) values (p_ip_hash);
  return true;
end;
$$;

revoke all on function public.consume_store_checkout_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_store_checkout_attempt(text) to service_role;
