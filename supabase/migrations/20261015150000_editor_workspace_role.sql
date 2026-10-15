begin;

-- Editors may update operational workspace data, but only administrators may
-- access the account and role management RPCs.
alter table public.baze_workspace_members
  drop constraint if exists baze_workspace_members_role_check;
alter table public.baze_workspace_members
  add constraint baze_workspace_members_role_check
  check (role in ('admin', 'editor', 'view_only'));

alter table baze_private.workspace_access_provisions
  drop constraint if exists workspace_access_provisions_role_check;
alter table baze_private.workspace_access_provisions
  add constraint workspace_access_provisions_role_check
  check (role in ('admin', 'editor', 'view_only'));

drop policy if exists workspace_write on public.baze_workspaces;
create policy workspace_write on public.baze_workspaces for update to authenticated
using (exists (
  select 1 from public.baze_workspace_members m
  where m.workspace_id = id and m.user_id = (select auth.uid()) and m.role in ('admin', 'editor')
)) with check (exists (
  select 1 from public.baze_workspace_members m
  where m.workspace_id = id and m.user_id = (select auth.uid()) and m.role in ('admin', 'editor')
));

create or replace function public.baze_save_workspace(workspace_id uuid, expected_revision integer, next_payload jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved_revision integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_save_workspace.workspace_id
      and m.user_id = auth.uid() and m.role in ('admin', 'editor')
  ) then raise exception 'Editor or administrator access is required to change this workspace'; end if;
  update public.baze_workspaces set payload = next_payload
    where id = workspace_id and revision = expected_revision returning revision into saved_revision;
  if saved_revision is null then raise exception 'Workspace changed in another session. Back up changes and reload.'; end if;
  return saved_revision;
end $$;
revoke all on function public.baze_save_workspace(uuid, integer, jsonb) from public, anon;
grant execute on function public.baze_save_workspace(uuid, integer, jsonb) to authenticated;

-- Workspace access remains administrator-only. The only change is that Admins
-- may now assign Editor, while demoting an Admin still preserves one Admin.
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
  if normalized_email = '' or normalized_email not like '%@%'
      or access_role not in ('admin', 'editor', 'view_only') then
    raise exception 'Enter a valid email and choose admin, editor, or view-only access';
  end if;

  select u.id into target_user_id from auth.users u where lower(u.email) = normalized_email;
  select m.role into existing_role from public.baze_workspace_members m
  where m.workspace_id = baze_provision_workspace_access.workspace_id and m.user_id = target_user_id;
  if existing_role = 'admin' and access_role <> 'admin' then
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

commit;
