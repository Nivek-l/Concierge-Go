-- Reserve a verified Go Agent before the customer is allowed to pay.
-- Reservations are temporary; successful payment converts one into the
-- existing task_assignments record, preserving the established payout model.

create table public.agent_task_reservations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  quote_id uuid not null references public.task_quotes(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete restrict,
  status text not null default 'reserved'
    check (status in ('reserved', 'confirmed', 'expired', 'released')),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index agent_task_reservations_one_open_per_task
  on public.agent_task_reservations(task_id) where status = 'reserved';
create index agent_task_reservations_agent_expiry
  on public.agent_task_reservations(agent_id, status, expires_at);

create trigger set_updated_at
  before update on public.agent_task_reservations
  for each row execute function public.set_updated_at();

alter table public.agent_task_reservations enable row level security;

create policy "customers read own task reservations"
  on public.agent_task_reservations for select
  using (exists (
    select 1 from public.tasks t
    where t.id = task_id and t.customer_id = auth.uid()
  ));

create policy "admins manage agent reservations"
  on public.agent_task_reservations for all
  using (public.is_admin()) with check (public.is_admin());

grant select on public.agent_task_reservations to authenticated;
grant all on public.agent_task_reservations to service_role;

-- Lock the task, then lock a suitable agent row. Workload includes both live
-- assignments and unexpired reservations, preventing concurrent double-booking.
create or replace function public.reserve_agent_for_payment(
  p_task_id uuid,
  p_quote_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  task_row public.tasks;
  quote_row public.task_quotes;
  candidate record;
  active_count integer;
  reservation_id uuid;
  existing_reservation public.agent_task_reservations;
  reservation_expiry timestamptz := now() + interval '20 minutes';
begin
  select * into task_row
  from public.tasks
  where id = p_task_id
  for update;

  if task_row.id is null or task_row.customer_id <> auth.uid() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if task_row.status not in ('quoted', 'awaiting_payment') then
    raise exception 'task_not_ready_for_reservation' using errcode = 'P0001';
  end if;

  select * into quote_row
  from public.task_quotes
  where id = p_quote_id and task_id = p_task_id
  for update;

  if quote_row.id is null or quote_row.status not in ('sent', 'accepted') then
    raise exception 'quote_not_open' using errcode = 'P0001';
  end if;
  if quote_row.expires_at <= now() then
    raise exception 'quote_expired' using errcode = 'P0001';
  end if;

  update public.agent_task_reservations
  set status = 'expired'
  where task_id = p_task_id and status = 'reserved' and expires_at <= now();

  -- Idempotent retry: keep a still-valid hold instead of inserting a duplicate.
  select * into existing_reservation
  from public.agent_task_reservations
  where task_id = p_task_id and status = 'reserved' and expires_at > now()
  for update;

  if existing_reservation.id is not null then
    return jsonb_build_object(
      'reservation_id', existing_reservation.id,
      'agent_id', existing_reservation.agent_id,
      'expires_at', existing_reservation.expires_at
    );
  end if;

  for candidate in
    select a.id, a.profile_id, a.max_active_tasks
    from public.agents a
    where a.verification_status = 'verified'
      and a.is_available = true
      and (task_row.city_id is null or exists (
        select 1 from public.agent_service_areas asa
        where asa.agent_id = a.id and asa.city_id = task_row.city_id
      ))
    order by
      (select count(*) from public.task_assignments ta
       where ta.agent_id = a.id and ta.status = 'active')
      + (select count(*) from public.agent_task_reservations r
         where r.agent_id = a.id and r.status = 'reserved' and r.expires_at > now()) asc,
      a.rating desc,
      a.rating_count desc,
      a.joined_at asc
    for update of a skip locked
  loop
    select
      (select count(*) from public.task_assignments ta
       where ta.agent_id = candidate.id and ta.status = 'active')
      + (select count(*) from public.agent_task_reservations r
         where r.agent_id = candidate.id and r.status = 'reserved' and r.expires_at > now())
    into active_count;

    if active_count < candidate.max_active_tasks then
      reservation_id := gen_random_uuid();
      insert into public.agent_task_reservations(
        id, task_id, quote_id, agent_id, status, expires_at
      ) values (
        reservation_id, p_task_id, p_quote_id, candidate.id, 'reserved', reservation_expiry
      );

      update public.task_quotes
      set status = 'accepted', responded_at = now()
      where id = p_quote_id;

      update public.tasks
      set status = 'awaiting_payment'
      where id = p_task_id;

      return jsonb_build_object(
        'reservation_id', reservation_id,
        'agent_id', candidate.id,
        'expires_at', reservation_expiry
      );
    end if;
  end loop;

  raise exception 'no_verified_agent_available' using errcode = 'P0001';
end;
$$;

revoke all on function public.reserve_agent_for_payment(uuid, uuid) from public, anon;
grant execute on function public.reserve_agent_for_payment(uuid, uuid) to authenticated;

-- Called only after the payment provider has been verified server-side. This
-- transaction turns the reservation into the existing active assignment and
-- updates the task, so agent dashboards and payout logic remain unchanged.
create or replace function public.confirm_agent_reservation_for_payment(p_task_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  task_row public.tasks;
  reservation_row public.agent_task_reservations;
  agent_profile_id uuid;
  agent_name text;
  payout bigint;
  assignment_id uuid;
  existing_agent_id uuid;
  candidate record;
  active_count integer;
  created boolean := false;
begin
  if not exists (
    select 1 from public.payments p
    where p.task_id = p_task_id and p.status = 'succeeded'
  ) then
    raise exception 'payment_not_verified' using errcode = 'P0001';
  end if;

  select * into task_row from public.tasks where id = p_task_id for update;
  if task_row.id is null then
    raise exception 'task_not_found' using errcode = 'P0002';
  end if;

  -- If the customer cancelled while checkout was still open, do not silently
  -- resurrect the task. The verified payment is surfaced to operations.
  if task_row.status = 'cancelled' then
    return jsonb_build_object(
      'assignment_created', false,
      'requires_operations_review', true,
      'reason', 'task_cancelled_after_payment_started'
    );
  end if;

  select ta.id, ta.agent_id into assignment_id, existing_agent_id
  from public.task_assignments ta
  where ta.task_id = p_task_id and ta.status = 'active'
  limit 1;

  if assignment_id is not null then
    select a.profile_id, p.full_name into agent_profile_id, agent_name
    from public.agents a join public.profiles p on p.id = a.profile_id
    where a.id = existing_agent_id;
    return jsonb_build_object(
      'assignment_id', assignment_id,
      'agent_id', existing_agent_id,
      'profile_id', agent_profile_id,
      'agent_name', agent_name,
      'agent_created', false
    );
  end if;

  select * into reservation_row
  from public.agent_task_reservations
  where task_id = p_task_id and status = 'reserved'
  order by created_at desc
  limit 1
  for update;

  -- A checkout can complete after a reservation expires. Do not assign an
  -- agent whose slot may already have been offered elsewhere. Try a fresh
  -- capacity-checked match; if none exists, keep the paid task in operations'
  -- queue rather than failing reconciliation after money has been captured.
  if reservation_row.id is null or reservation_row.expires_at <= now() then
    if reservation_row.id is not null then
      update public.agent_task_reservations
      set status = 'expired', updated_at = now()
      where id = reservation_row.id and status = 'reserved';
    end if;

    select a.id, a.profile_id, a.max_active_tasks into candidate
    from public.agents a
    where a.verification_status = 'verified'
      and a.is_available = true
      and (task_row.city_id is null or exists (
        select 1 from public.agent_service_areas asa
        where asa.agent_id = a.id and asa.city_id = task_row.city_id
      ))
      and (
        select count(*) from public.task_assignments ta
        where ta.agent_id = a.id and ta.status = 'active'
      ) + (
        select count(*) from public.agent_task_reservations r
        where r.agent_id = a.id and r.status = 'reserved' and r.expires_at > now()
      ) < a.max_active_tasks
    order by
      (select count(*) from public.task_assignments ta
       where ta.agent_id = a.id and ta.status = 'active')
      + (select count(*) from public.agent_task_reservations r
         where r.agent_id = a.id and r.status = 'reserved' and r.expires_at > now()) asc,
      a.rating desc,
      a.rating_count desc,
      a.joined_at asc
    limit 1
    for update of a skip locked;

    if candidate.id is null then
      update public.tasks
      set status = 'paid', paid_at = coalesce(paid_at, now())
      where id = p_task_id and status = 'awaiting_payment';
      return jsonb_build_object(
        'assignment_created', false,
        'requires_operations_review', true,
        'reason', 'no_agent_available_after_payment'
      );
    end if;

    select agent_payout_kobo into payout
    from public.task_quotes
    where id = (
      select id from public.task_quotes
      where task_id = p_task_id and status = 'accepted'
      order by created_at desc limit 1
    );

    insert into public.task_assignments(
      task_id, agent_id, assigned_by, status, agent_payout_kobo, accepted_at
    ) values (
      p_task_id, candidate.id, null, 'active', coalesce(payout, 0), now()
    ) returning id into assignment_id;

    update public.tasks
    set status = 'assigned', paid_at = coalesce(paid_at, now()), assigned_at = now()
    where id = p_task_id;

    update public.agents
    set accepted_assignments = accepted_assignments + 1
    where id = candidate.id;

    select p.id, p.full_name into agent_profile_id, agent_name
    from public.profiles p where p.id = candidate.profile_id;

    return jsonb_build_object(
      'assignment_id', assignment_id,
      'agent_id', candidate.id,
      'profile_id', agent_profile_id,
      'agent_name', agent_name,
      'agent_created', true,
      'fallback_match', true
    );
  end if;

  select a.profile_id, p.full_name into agent_profile_id, agent_name
  from public.agents a join public.profiles p on p.id = a.profile_id
  where a.id = reservation_row.agent_id
  for update of a;

  select agent_payout_kobo into payout
  from public.task_quotes where id = reservation_row.quote_id;

  insert into public.task_assignments(
    task_id, agent_id, assigned_by, status, agent_payout_kobo, accepted_at
  ) values (
    p_task_id, reservation_row.agent_id, null, 'active', coalesce(payout, 0), now()
  ) returning id into assignment_id;

  update public.agent_task_reservations
  set status = 'confirmed', confirmed_at = now()
  where id = reservation_row.id;

  update public.tasks
  set status = 'assigned', paid_at = coalesce(paid_at, now()), assigned_at = now()
  where id = p_task_id;

  update public.agents
  set accepted_assignments = accepted_assignments + 1
  where id = reservation_row.agent_id;

  created := true;
  return jsonb_build_object(
    'assignment_id', assignment_id,
    'agent_id', reservation_row.agent_id,
    'profile_id', agent_profile_id,
    'agent_name', agent_name,
    'agent_created', created
  );
end;
$$;

revoke all on function public.confirm_agent_reservation_for_payment(uuid) from public, anon, authenticated;
grant execute on function public.confirm_agent_reservation_for_payment(uuid) to service_role;


-- Cancelling an unpaid task must immediately free its reserved agent slot.
create or replace function public.release_reserved_agent_on_task_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.agent_task_reservations
    set status = 'released'
    where task_id = new.id and status = 'reserved';
  end if;
  return null;
end;
$$;

create trigger tasks_release_agent_reservation_on_cancel
  after update of status on public.tasks
  for each row execute function public.release_reserved_agent_on_task_cancel();

revoke all on function public.release_reserved_agent_on_task_cancel() from public, anon, authenticated;
