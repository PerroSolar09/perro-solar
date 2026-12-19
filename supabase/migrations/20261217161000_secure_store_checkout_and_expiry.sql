-- Perro Solar store: restrict order creation to the trusted Edge Function
-- and automatically release stock from abandoned checkout reservations.

create extension if not exists pg_cron;

revoke all on function public.create_store_order(
  text, text, text, text, text, jsonb, text
) from public, anon, authenticated;

grant execute on function public.create_store_order(
  text, text, text, text, text, jsonb, text
) to service_role;

do $$
begin
  if not exists (
    select 1
    from cron.job
    where jobname = 'expire-store-orders'
  ) then
    perform cron.schedule(
      'expire-store-orders',
      '*/5 * * * *',
      'select public.expire_store_orders();'
    );
  end if;
end
$$;
