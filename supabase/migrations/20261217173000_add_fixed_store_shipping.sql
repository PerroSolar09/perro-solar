-- Fixed delivery charge for all destinations, inside and outside Bogota.
alter table public.store_orders
  add column if not exists shipping_cop integer not null default 10000
    check (shipping_cop >= 0);

alter table public.store_orders
  add column if not exists total_cop integer
  generated always as (subtotal_cop + shipping_cop) stored;
