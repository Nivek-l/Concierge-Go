-- Enforce agent workload capacity for every assignment path, including
-- agent self-claims and future server actions. Row-locking the agent serializes
-- assignment creation against concurrent reservations.

create or replace function public.enforce_agent_task_capacity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  capacity_limit integer;
  occupied_slots integer;
begin
  if new.status <> 'active' then
    return new;
  end if;

  select max_active_tasks into capacity_limit
  from public.agents
  where id = new.agent_id
  for update;

  if capacity_limit is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  select
    (select count(*) from public.task_assignments ta
      where ta.agent_id = new.agent_id
        and ta.status = 'active'
        and ta.task_id <> new.task_id)
    + (select count(*) from public.agent_task_reservations r
      where r.agent_id = new.agent_id
        and r.status = 'reserved'
        and r.expires_at > now()
        and r.task_id <> new.task_id)
  into occupied_slots;

  if occupied_slots >= capacity_limit then
    raise exception 'agent_at_capacity' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists task_assignments_enforce_agent_capacity on public.task_assignments;
create trigger task_assignments_enforce_agent_capacity
  before insert or update of agent_id, status on public.task_assignments
  for each row execute function public.enforce_agent_task_capacity();

revoke all on function public.enforce_agent_task_capacity() from public, anon, authenticated;
