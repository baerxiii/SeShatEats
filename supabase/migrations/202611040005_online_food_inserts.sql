-- Online search results must be saved before food_logs can reference them.
-- These rows are shared catalog data, not verified provider records.
grant insert (category, item_name, calories, protein_g, carbs_g, fat_g,
  fiber_g, sodium_mg, source, serving_measure, weight_g)
  on public.canada_foods to authenticated;

drop policy if exists canada_foods_online_insert on public.canada_foods;
create policy canada_foods_online_insert on public.canada_foods
  for insert to authenticated
  with check (source in ('USDA', 'Open Food Facts'));

-- Serial-backed IDs need sequence privileges; identity columns may not.
do $$
declare
  id_sequence text := pg_get_serial_sequence('public.canada_foods', 'id');
begin
  if id_sequence is not null then
    execute format('grant usage on sequence %s to authenticated', id_sequence);
  end if;
end
$$;
