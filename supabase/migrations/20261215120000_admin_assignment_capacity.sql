-- Serialize operations-driven assignment against agent reservations and
-- active workload. The action still checks admin access; this RPC repeats the
-- check inside the transaction and enforces capacity under a row lock.

create or replace function public.admin_assign_task_agent(
  p_task_id uuid,
  p_agent_id uuid,
  p_admin_id uuid,
  p_note text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  task_row public.tasks%rowtype;
  agent_row public.agents%rowtype;
  existing_assignment public.task_assignments%rowtype;
  assignment_id uuid;
  payout bigint := 0;
  active_count integer := 0;
  agent_profile_id uuid;
  agent_name text;
  customer_phone text;
begin
  if auth.uid() is null or p_admin_id is distinct from auth.uid()
    or not exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin' and is_suspended = false
    )
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into task_row
  from public.tasks
  where id = p_task_id
  for update;

  if task_row.id is null then
    raise exception 'task_not_found' using errcode = 'P0002';
  end if;
  if task_row.status not in ('paid', 'assigned') then
    raise exception 'task_not_ready_for_assignment' using errcode = 'P0001';
  end if;

  select * into agent_row
  from public.agents
  where id = p_agent_id
  for update;

  if agent_row.id is null or agent_row.verification_status <> 'verified'
    or agent_row.is_available = false
  then
    raise exception 'agent_unavailable_or_unverified' using errcode = 'P0001';
  end if;

  if task_row.city_id is not null and not exists (
    select 1 from public.agent_service_areas asa
    where asa.agent_id = p_agent_id and asa.city_id = task_row.city_id
  ) then
    raise exception 'agent_does_not_cover_task_city' using errcode = 'P0001';
  end if;

  select * into existing_assignment
  from public.task_assignments
  where task_id = p_task_id and status = 'active'
  limit 1
  for update;

  if existing_assignment.id is not null and existing_assignment.agent_id = p_agent_id then
    select p.id, p.full_name into agent_profile_id, agent_name
    from public.profiles p where p.id = agent_row.profile_id;
    select phone into customer_phone from public.profiles where id = task_row.customer_id;
    return jsonb_build_object(
      'assignment_id', existing_assignment.id,
      'agent_profile_id', agent_profile_id,
      'agent_name', coalesce(agent_name, 'Your Go Agent'),
      'customer_phone', customer_phone,
      'already_assigned', true
    );
  end if;

  select
    (select count(*) from public.task_assignments ta
      where ta.agent_id = p_agent_id and ta.status = 'active' and ta.task_id <> p_task_id)
    + (select count(*) from public.agent_task_reservations r
      where r.agent_id = p_agent_id and r.status = 'reserved'
        and r.expires_at > now() and r.task_id <> p_task_id)
  into active_count;

  if active_count >= agent_row.max_active_tasks then
    raise exception 'agent_at_capacity' using errcode = 'P0001';
  end if;

  select agent_payout_kobo into payout
  from public.task_quotes
  where task_id = p_task_id and status = 'accepted'
  order by created_at desc
  limit 1;

  if existing_assignment.id is not null then
    update public.task_assignments
    set status = 'reassigned',
        released_at = now(),
        release_reason = coalesce(nullif(btrim(p_note), ''), 'Reassigned by operations.'),
        updated_at = now()
    where id = existing_assignment.id;
  end if;

  insert into public.task_assignments(
    task_id, agent_id, assigned_by, status, agent_payout_kobo, accepted_at
  ) values (
    p_task_id, p_agent_id, p_admin_id, 'active', coalesce(payout, 0), now()
  ) returning id into assignment_id;

  update public.tasks
  set status = 'assigned', assigned_at = now(), updated_at = now()
  where id = p_task_id;

  update public.agents
  set accepted_assignments = accepted_assignments + 1,
      updated_at = now()
  where id = p_agent_id;

  select p.id, p.full_name into agent_profile_id, agent_name
  from public.profiles p where p.id = agent_row.profile_id;
  select phone into customer_phone from public.profiles where id = task_row.customer_id;

  return jsonb_build_object(
    'assignment_id', assignment_id,
    'agent_profile_id', agent_profile_id,
    'agent_name', coalesce(agent_name, 'Your Go Agent'),
    'customer_phone', customer_phone,
    'already_assigned', false
  );
end;
$$;

revoke all on function public.admin_assign_task_agent(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.admin_assign_task_agent(uuid, uuid, uuid, text) to authenticated;
