-- Reserve a verified Go Agent before the customer pays.
-- Reservations are separate from task_assignments so existing agent dashboards
-- continue to treat only paid, confirmed work as active assignments.

create table if not exists public.agent_reservations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  quote_id uuid not null references public.task_quotes(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete restrict,
  status text not null default 'reserved'
    check (status in ('reserved', 'confirmed', 'released', 'expired')),
  reserved_until timestamptz not null,
  confirmed_at timestamptz,
  released_at timestamptz,
  release_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists agent_reservations_one_open_task_idx
  on public.agent_reservations(task_id) where status = 'reserved';
create unique index if not exists agent_reservations_one_open_agent_idx
  on public.agent_reservations(agent_id) where status = 'reserved';
create index if not exists agent_reservations_expiry_idx
  on public.agent_reservations(reserved_until) where status = 'reserved';

alter table public.agent_reservations enable row level security;
-- No direct client policies: reservations are only changed by the guarded RPCs.

create or replace function public.accept_quote_and_reserve_agent(
  p_task_id uuid,
  p_quote_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid := auth.uid();
  v_task public.tasks%rowtype;
  v_quote public.task_quotes%rowtype;
  v_agent public.agents%rowtype;
  v_reservation public.agent_reservations%rowtype;
  v_now timestamptz := now();
begin
  if v_customer_id is null then
    raise exception 'You must be signed in to accept a quote.';
  end if;

  select * into v_task
  from public.tasks
  where id = p_task_id
  for update;

  if not found or v_task.customer_id <> v_customer_id then
    raise exception 'Task not found or access denied.';
  end if;
  if v_task.status not in ('quoted', 'under_review', 'submitted', 'awaiting_payment') then
    raise exception 'This task is no longer accepting a quote.';
  end if;

  select * into v_quote
  from public.task_quotes
  where id = p_quote_id and task_id = p_task_id
  for update;

  if not found or v_quote.status not in ('sent', 'accepted') then
    raise exception 'This quote is no longer available.';
  end if;
  if v_quote.expires_at <= v_now then
    update public.task_quotes set status = 'expired', updated_at = v_now where id = p_quote_id;
    raise exception 'This quote has expired. Ask operations for an updated quote.';
  end if;

  -- Expired holds no longer consume agent capacity.
  update public.agent_reservations
  set status = 'expired', released_at = v_now, release_reason = 'Reservation expired before payment.',
      updated_at = v_now
  where status = 'reserved' and reserved_until <= v_now;

  -- A retry after a network interruption returns the existing valid hold.
  select * into v_reservation
  from public.agent_reservations
  where task_id = p_task_id and status = 'reserved' and reserved_until > v_now
  for update;

  if found then
    update public.task_quotes
    set status = 'accepted', responded_at = coalesce(responded_at, v_now), updated_at = v_now
    where id = p_quote_id;
    update public.tasks set status = 'awaiting_payment', updated_at = v_now where id = p_task_id;
    return jsonb_build_object('reservation_id', v_reservation.id, 'agent_id', v_reservation.agent_id,
      'reserved_until', v_reservation.reserved_until);
  end if;

  -- Locking the chosen agent serializes concurrent reservations against its
  -- capacity. Active assignments and unexpired holds both count toward capacity.
  select a.* into v_agent
  from public.agents a
  where a.verification_status = 'verified'
    and a.is_available = true
    and exists (
      select 1 from public.agent_service_areas asa
      where asa.agent_id = a.id and asa.city_id = v_task.city_id
    )
    and (
      select count(*) from public.task_assignments ta
      where ta.agent_id = a.id and ta.status = 'active'
    ) + (
      select count(*) from public.agent_reservations ar
      where ar.agent_id = a.id and ar.status = 'reserved' and ar.reserved_until > v_now
    ) < a.max_active_tasks
  order by
    case when exists (
      select 1 from public.agent_service_areas asa
      where asa.agent_id = a.id and asa.city_id = v_task.city_id
        and lower(asa.area_name) = lower(coalesce(v_task.location_area, ''))
    ) then 0 else 1 end,
    a.rating desc,
    a.completed_tasks desc,
    a.created_at asc
  for update skip locked
  limit 1;

  if not found then
    raise exception 'No verified Go Agent is currently available in this service area. Please try again shortly or contact operations.';
  end if;

  insert into public.agent_reservations(task_id, quote_id, agent_id, reserved_until)
  values (p_task_id, p_quote_id, v_agent.id, v_now + interval '30 minutes')
  returning * into v_reservation;

  update public.task_quotes
  set status = 'accepted', responded_at = v_now, updated_at = v_now
  where id = p_quote_id;
  update public.tasks set status = 'awaiting_payment', updated_at = v_now where id = p_task_id;

  return jsonb_build_object('reservation_id', v_reservation.id, 'agent_id', v_agent.id,
    'reserved_until', v_reservation.reserved_until);
end;
$$;

create or replace function public.confirm_task_agent_reservation(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reservation public.agent_reservations%rowtype;
  v_assignment public.task_assignments%rowtype;
  v_task public.tasks%rowtype;
  v_agent_profile_id uuid;
  v_agent_name text;
  v_customer_phone text;
  v_now timestamptz := now();
begin
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'Task not found.'; end if;

  select * into v_reservation
  from public.agent_reservations
  where task_id = p_task_id and status = 'reserved'
  order by created_at desc limit 1
  for update;

  if not found then
    return null;
  end if;

  if v_reservation.reserved_until <= v_now then
    update public.agent_reservations
    set status = 'expired', released_at = v_now,
        release_reason = 'Payment was verified after the reservation expired.', updated_at = v_now
    where id = v_reservation.id;
    return null;
  end if;

  select * into v_assignment
  from public.task_assignments
  where task_id = p_task_id and status = 'active'
  limit 1;

  if not found then
    insert into public.task_assignments(
      task_id, agent_id, assigned_by, status, agent_payout_kobo, accepted_at
    )
    select p_task_id, v_reservation.agent_id, null, 'active', q.agent_payout_kobo, v_now
    from public.task_quotes q where q.id = v_reservation.quote_id
    returning * into v_assignment;
  end if;

  update public.agent_reservations
  set status = 'confirmed', confirmed_at = v_now, updated_at = v_now
  where id = v_reservation.id;

  update public.tasks
  set status = 'assigned', paid_at = coalesce(paid_at, v_now),
      assigned_at = coalesce(assigned_at, v_now), updated_at = v_now
  where id = p_task_id and status in ('awaiting_payment', 'paid');

  select p.id, p.full_name into v_agent_profile_id, v_agent_name
  from public.agents a join public.profiles p on p.id = a.profile_id
  where a.id = v_reservation.agent_id;

  select phone into v_customer_phone from public.profiles where id = v_task.customer_id;

  return jsonb_build_object(
    'assignment_id', v_assignment.id,
    'agent_id', v_reservation.agent_id,
    'agent_profile_id', v_agent_profile_id,
    'agent_name', coalesce(v_agent_name, 'Your Go Agent'),
    'customer_id', v_task.customer_id,
    'customer_phone', v_customer_phone,
    'task_id', p_task_id
  );
end;
$$;

create or replace function public.release_task_agent_reservation(
  p_task_id uuid,
  p_reason text default 'Payment attempt failed.'
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.agent_reservations
  set status = 'released', released_at = now(), release_reason = left(p_reason, 500), updated_at = now()
  where task_id = p_task_id and status = 'reserved';
end;
$$;

revoke all on function public.accept_quote_and_reserve_agent(uuid, uuid) from public;
revoke all on function public.confirm_task_agent_reservation(uuid) from public;
revoke all on function public.release_task_agent_reservation(uuid, text) from public;
grant execute on function public.accept_quote_and_reserve_agent(uuid, uuid) to authenticated;
grant execute on function public.confirm_task_agent_reservation(uuid) to service_role;
grant execute on function public.release_task_agent_reservation(uuid, text) to service_role;
