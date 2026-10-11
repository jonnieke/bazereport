begin;

-- Workspace changes must use the compare-and-save RPC. Direct table updates
-- bypass its revision check and can overwrite another member's work.
revoke update(payload) on public.baze_workspaces from authenticated;

create or replace function public.baze_save_workspace(workspace_id uuid, expected_revision integer, next_payload jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved_revision integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_save_workspace.workspace_id and m.user_id = auth.uid()
  ) then
    raise exception 'A signed-in workspace member is required';
  end if;
  update public.baze_workspaces set payload = next_payload
    where id = workspace_id and revision = expected_revision returning revision into saved_revision;
  if saved_revision is null then raise exception 'Workspace changed in another session. Back up changes and reload.'; end if;
  return saved_revision;
end $$;
revoke all on function public.baze_save_workspace(uuid, integer, jsonb) from public, anon;
grant execute on function public.baze_save_workspace(uuid, integer, jsonb) to authenticated;

-- A reviewed statement may only become paid when its frozen calculation inputs
-- still match the current workspace. Re-review after any source change.
create or replace function baze_private.capture_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare previous_statement jsonb; next_statement jsonb;
begin
  if auth.uid() is null and current_setting('role', true) in ('anon','authenticated') then
    raise exception 'A signed-in workspace member is required';
  end if;
  if (jsonb_typeof(new.payload->'statements') = 'array') is not true then raise exception 'Statements must be an array'; end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s where jsonb_typeof(s->'id') is distinct from 'string' or coalesce(s->>'id','') = '' or coalesce(s->>'status','') not in ('reviewed','paid') or jsonb_typeof(s->'recordKeys') is distinct from 'array') then raise exception 'Invalid statement identity, status or consumption identities'; end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s group by s->>'id' having count(*) > 1) then raise exception 'Duplicate statement IDs'; end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s where s->>'status' = 'paid' and (coalesce(btrim(s->>'paymentReference'),'') = '' or coalesce(s->>'paidAt','') = '')) then raise exception 'Payment reference and date required'; end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s, lateral jsonb_array_elements_text(s->'recordKeys') k where s->>'status' = 'paid' group by k.value having count(distinct s->>'id') > 1) then raise exception 'Consumption already appears in another paid statement'; end if;
  if tg_op = 'UPDATE' then
    for previous_statement in select value from jsonb_array_elements(old.payload->'statements') loop
      select value into next_statement from jsonb_array_elements(new.payload->'statements') where value->>'id' = previous_statement->>'id';
      if next_statement is null then raise exception 'Saved statements cannot be removed'; end if;
      if previous_statement->>'status' = 'paid' and next_statement <> previous_statement then raise exception 'Paid statements are immutable'; end if;
      if (next_statement - array['status','paymentReference','paidAt']) <> (previous_statement - array['status','paymentReference','paidAt']) then raise exception 'Reviewed statement inputs are immutable'; end if;
      if previous_statement->>'status' = 'reviewed' and next_statement->>'status' = 'paid' and (
        new.payload->'imports' is distinct from previous_statement->'inputs'->'reports' or
        new.payload->'providers' is distinct from previous_statement->'inputs'->'providers' or
        new.payload->'titles' is distinct from previous_statement->'inputs'->'titles' or
        new.payload->'monthlyPools' is distinct from previous_statement->'inputs'->'monthlyPools'
      ) then raise exception 'Statement inputs changed after review. Create a new reviewed statement before recording payment'; end if;
      if next_statement->>'status' not in ('reviewed','paid') then raise exception 'Invalid statement status'; end if;
      if next_statement->>'status' = 'paid' and (coalesce(btrim(next_statement->>'paymentReference'),'') = '' or coalesce(next_statement->>'paidAt','') = '') then raise exception 'Payment reference and date required'; end if;
    end loop;
    new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  insert into baze_private.workspace_revisions(workspace_id,revision,actor_id,payload) values(new.id,new.revision,auth.uid(),new.payload);
  return new;
end $$;
revoke all on function baze_private.capture_revision() from public, anon, authenticated;
commit;
