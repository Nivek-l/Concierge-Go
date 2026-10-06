-- Concierge Go Pricing Engine v1
-- Deterministic execution rules plus a locally observed Calabar fare matrix.

create type public.pricing_category as enum ('grocery', 'document', 'parcel', 'inspection');
create type public.task_structure as enum ('one_off', 'follow_up', 'multi_stop');
create type public.fare_confidence as enum ('unknown', 'low', 'medium', 'high');

create table public.pricing_profiles (
  id uuid primary key default gen_random_uuid(),
  category public.pricing_category not null unique,
  base_price_kobo bigint not null check (base_price_kobo >= 0),
  included_waiting_minutes integer not null default 20 check (included_waiting_minutes >= 0),
  waiting_block_minutes integer not null default 30 check (waiting_block_minutes > 0),
  waiting_block_price_kobo bigint not null default 0 check (waiting_block_price_kobo >= 0),
  additional_stop_price_kobo bigint not null default 0 check (additional_stop_price_kobo >= 0),
  follow_up_execution_price_kobo bigint not null default 0 check (follow_up_execution_price_kobo >= 0),
  quick_band_price_kobo bigint not null default 0 check (quick_band_price_kobo >= 0),
  standard_band_price_kobo bigint not null default 0 check (standard_band_price_kobo >= 0),
  extended_band_price_kobo bigint not null default 0 check (extended_band_price_kobo >= 0),
  bulky_handling_price_kobo bigint not null default 0 check (bulky_handling_price_kobo >= 0),
  fragile_handling_price_kobo bigint not null default 0 check (fragile_handling_price_kobo >= 0),
  standard_inspection_price_kobo bigint not null default 0 check (standard_inspection_price_kobo >= 0),
  extended_inspection_price_kobo bigint not null default 0 check (extended_inspection_price_kobo >= 0),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.transport_zones (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id) on delete cascade,
  name text not null,
  normalized_name text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  latitude numeric(9,6),
  longitude numeric(9,6),
  radius_metres integer not null default 1500 check (radius_metres > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (city_id, normalized_name)
);

create table public.transport_routes (
  id uuid primary key default gen_random_uuid(),
  origin_zone_id uuid not null references public.transport_zones (id) on delete cascade,
  destination_zone_id uuid not null references public.transport_zones (id) on delete cascade,
  low_fare_kobo bigint check (low_fare_kobo >= 0),
  typical_fare_kobo bigint check (typical_fare_kobo >= 0),
  high_fare_kobo bigint check (high_fare_kobo >= 0),
  sample_count integer not null default 0 check (sample_count >= 0),
  confidence public.fare_confidence not null default 'unknown',
  last_observed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_route_different_zones check (origin_zone_id <> destination_zone_id),
  constraint transport_route_range check (
    (low_fare_kobo is null or typical_fare_kobo is null or low_fare_kobo <= typical_fare_kobo)
    and (high_fare_kobo is null or typical_fare_kobo is null or typical_fare_kobo <= high_fare_kobo)
  ),
  unique (origin_zone_id, destination_zone_id)
);

create table public.transport_observations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks (id) on delete set null,
  agent_id uuid references public.agents (id) on delete set null,
  origin_zone_id uuid not null references public.transport_zones (id) on delete restrict,
  destination_zone_id uuid not null references public.transport_zones (id) on delete restrict,
  estimated_fare_kobo bigint check (estimated_fare_kobo is null or estimated_fare_kobo >= 0),
  actual_fare_kobo bigint not null check (actual_fare_kobo > 0),
  distance_km numeric(8,2) check (distance_km is null or distance_km >= 0),
  duration_minutes integer check (duration_minutes is null or duration_minutes >= 0),
  observed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index transport_zones_city_idx on public.transport_zones (city_id, active);
create index transport_routes_origin_destination_idx on public.transport_routes (origin_zone_id, destination_zone_id);
create index transport_observations_route_idx on public.transport_observations (origin_zone_id, destination_zone_id, observed_at desc);

alter table public.tasks
  add column task_structure public.task_structure not null default 'one_off',
  add column expected_waiting_minutes integer check (expected_waiting_minutes is null or expected_waiting_minutes >= 0),
  add column item_count integer check (item_count is null or item_count >= 0),
  add column additional_stops integer not null default 0 check (additional_stops >= 0);

alter table public.task_quotes
  add column pricing_snapshot jsonb,
  add column pricing_confidence public.fare_confidence,
  add column requires_manual_review boolean not null default false;

create or replace function public.refresh_transport_route(
  p_origin_zone_id uuid,
  p_destination_zone_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_low bigint;
  v_median bigint;
  v_high bigint;
  v_confidence public.fare_confidence;
  v_last timestamptz;
begin
  select count(*)::integer,
         percentile_cont(0.25) within group (order by actual_fare_kobo)::bigint,
         percentile_cont(0.50) within group (order by actual_fare_kobo)::bigint,
         percentile_cont(0.75) within group (order by actual_fare_kobo)::bigint,
         max(observed_at)
    into v_count, v_low, v_median, v_high, v_last
  from public.transport_observations
  where origin_zone_id = p_origin_zone_id
    and destination_zone_id = p_destination_zone_id;

  v_confidence := case
    when v_count = 0 then 'unknown'::public.fare_confidence
    when v_count < 5 then 'low'::public.fare_confidence
    when v_count < 15 then 'medium'::public.fare_confidence
    else 'high'::public.fare_confidence
  end;

  insert into public.transport_routes (
    origin_zone_id, destination_zone_id, low_fare_kobo, typical_fare_kobo,
    high_fare_kobo, sample_count, confidence, last_observed_at, updated_at
  ) values (
    p_origin_zone_id, p_destination_zone_id, v_low, v_median,
    v_high, v_count, v_confidence, v_last, now()
  )
  on conflict (origin_zone_id, destination_zone_id) do update set
    low_fare_kobo = excluded.low_fare_kobo,
    typical_fare_kobo = excluded.typical_fare_kobo,
    high_fare_kobo = excluded.high_fare_kobo,
    sample_count = excluded.sample_count,
    confidence = excluded.confidence,
    last_observed_at = excluded.last_observed_at,
    updated_at = now();
end;
$$;

create or replace function public.update_transport_route_from_observation()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.refresh_transport_route(new.origin_zone_id, new.destination_zone_id);
  return new;
end;
$$;

create trigger transport_observation_refresh_route
after insert or update of actual_fare_kobo on public.transport_observations
for each row execute function public.update_transport_route_from_observation();

alter table public.pricing_profiles enable row level security;
alter table public.transport_zones enable row level security;
alter table public.transport_routes enable row level security;
alter table public.transport_observations enable row level security;

create policy "authenticated users read pricing profiles" on public.pricing_profiles
  for select to authenticated using (active or public.is_admin());
create policy "admins manage pricing profiles" on public.pricing_profiles
  for all using (public.is_admin()) with check (public.is_admin());
create policy "authenticated users read transport zones" on public.transport_zones
  for select to authenticated using (active or public.is_admin());
create policy "admins manage transport zones" on public.transport_zones
  for all using (public.is_admin()) with check (public.is_admin());
create policy "authenticated users read transport routes" on public.transport_routes
  for select to authenticated using (true);
create policy "admins manage transport routes" on public.transport_routes
  for all using (public.is_admin()) with check (public.is_admin());
create policy "admins read transport observations" on public.transport_observations
  for select using (public.is_admin());
create policy "agents record own transport observations" on public.transport_observations
  for insert with check (agent_id = public.current_agent_id());
create policy "admins manage transport observations" on public.transport_observations
  for all using (public.is_admin()) with check (public.is_admin());

grant select on public.pricing_profiles, public.transport_zones, public.transport_routes to authenticated;
grant select, insert on public.transport_observations to authenticated;

-- Deliberately conservative starter settings. Operations can change every value.
insert into public.pricing_profiles (
  category, base_price_kobo, waiting_block_price_kobo, additional_stop_price_kobo,
  follow_up_execution_price_kobo, quick_band_price_kobo, standard_band_price_kobo,
  extended_band_price_kobo, bulky_handling_price_kobo, fragile_handling_price_kobo,
  standard_inspection_price_kobo, extended_inspection_price_kobo
) values
  ('grocery', 100000, 50000, 50000, 75000, 0, 50000, 100000, 0, 0, 0, 0),
  ('document', 80000, 50000, 50000, 80000, 0, 0, 0, 0, 0, 0, 0),
  ('parcel', 80000, 50000, 50000, 75000, 0, 0, 0, 100000, 50000, 0, 0),
  ('inspection', 150000, 50000, 50000, 100000, 0, 0, 0, 0, 0, 100000, 200000);

insert into public.transport_zones (city_id, name)
select c.id, zone.name
from public.cities c
cross join (values
  ('UNICAL'), ('Etta Agbor'), ('Marian'), ('State Housing'), ('Ekorinim'),
  ('Watt'), ('Calabar South'), ('8 Miles'), ('Goldie'), ('Atimbo'), ('Airport')
) as zone(name)
where c.slug = 'calabar'
on conflict (city_id, normalized_name) do nothing;
