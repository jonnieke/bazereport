begin;

create or replace function public.baze_provision_workspace_access(workspace_id uuid, member_email text, access_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  normalized_email text := lower(btrim(member_email));
  target_user_id uuid;
  existing_role text;
  admin_count integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_provision_workspace_access.workspace_id
      and m.user_id = auth.uid() and m.role = 'admin'
  ) then raise exception 'Administrator access is required to manage workspace access'; end if;
  if normalized_email = '' or normalized_email not like '%@%' or access_role not in ('admin', 'view_only') then
    raise exception 'Enter a valid email and choose admin or view-only access';
  end if;

  select u.id into target_user_id from auth.users u where lower(u.email) = normalized_email;
  select m.role into existing_role from public.baze_workspace_members m
  where m.workspace_id = baze_provision_workspace_access.workspace_id and m.user_id = target_user_id;
  if existing_role = 'admin' and access_role = 'view_only' then
    perform 1 from public.baze_workspaces w where w.id = baze_provision_workspace_access.workspace_id for update;
    if not exists (
      select 1 from public.baze_workspace_members m
      where m.workspace_id = baze_provision_workspace_access.workspace_id
        and m.user_id = auth.uid() and m.role = 'admin'
    ) then raise exception 'Administrator access is required to manage workspace access'; end if;
    select count(*) into admin_count from public.baze_workspace_members m
    where m.workspace_id = baze_provision_workspace_access.workspace_id and m.role = 'admin';
    if admin_count <= 1 then raise exception 'At least one administrator must remain in the workspace'; end if;
  end if;

  insert into baze_private.workspace_access_provisions(workspace_id, email, role)
  values (baze_provision_workspace_access.workspace_id, normalized_email, access_role)
  on conflict (workspace_id, email) do update set role = excluded.role, provisioned_at = now();
  insert into public.baze_workspace_members(workspace_id, user_id, role)
  select baze_provision_workspace_access.workspace_id, u.id, access_role
  from auth.users u where lower(u.email) = normalized_email
  on conflict (workspace_id, user_id) do update set role = excluded.role;
end $$;
revoke all on function public.baze_provision_workspace_access(uuid, text, text) from public, anon;
grant execute on function public.baze_provision_workspace_access(uuid, text, text) to authenticated;

create or replace function public.baze_remove_workspace_access(workspace_id uuid, member_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  normalized_email text := lower(btrim(member_email));
  target_user_id uuid;
  target_role text;
  admin_count integer;
begin
  if auth.uid() is null then raise exception 'Administrator access is required to manage workspace access'; end if;
  perform 1 from public.baze_workspaces w where w.id = baze_remove_workspace_access.workspace_id for update;
  if not found then raise exception 'Workspace could not be found'; end if;
  if not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_remove_workspace_access.workspace_id
      and m.user_id = auth.uid() and m.role = 'admin'
  ) then raise exception 'Administrator access is required to manage workspace access'; end if;
  if normalized_email = '' or normalized_email not like '%@%' then raise exception 'Enter a valid email address'; end if;

  select u.id into target_user_id from auth.users u where lower(u.email) = normalized_email;
  if target_user_id = auth.uid() then raise exception 'You cannot remove your own workspace access'; end if;
  select p.role into target_role from baze_private.workspace_access_provisions p
  where p.workspace_id = baze_remove_workspace_access.workspace_id and p.email = normalized_email;
  if target_role is null then raise exception 'No provisioned workspace access exists for this email'; end if;
  if target_role = 'admin' then
    select count(*) into admin_count from public.baze_workspace_members m
    where m.workspace_id = baze_remove_workspace_access.workspace_id and m.role = 'admin';
    if admin_count <= 1 then raise exception 'At least one administrator must remain in the workspace'; end if;
  end if;

  if target_user_id is not null then
    delete from public.baze_workspace_members m
    where m.workspace_id = baze_remove_workspace_access.workspace_id and m.user_id = target_user_id;
  end if;
  delete from baze_private.workspace_access_provisions p
  where p.workspace_id = baze_remove_workspace_access.workspace_id and p.email = normalized_email;
end $$;
revoke all on function public.baze_remove_workspace_access(uuid, text) from public, anon;
grant execute on function public.baze_remove_workspace_access(uuid, text) to authenticated;

commit;
