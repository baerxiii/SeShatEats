-- Sugar is optional: NULL means the source did not provide a value.
alter table public.restaurant_foods add column if not exists sugar_g numeric;
alter table public.canada_foods add column if not exists sugar_g numeric;
