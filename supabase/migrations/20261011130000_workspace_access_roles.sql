begin;

-- Existing workspace members retain full access. New provisioned users may be
-- administrators or read-only reviewers.
alter table public.baze_workspace_members
  add column role text not null default 'admin'
  check (role in ('admin', 'view_only'));

create table baze_private.workspace_access_provisions (
  workspace_id uuid not null references public.baze_workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'view_only')),
  provisioned_at timestamptz not null default now(),
  primary key (workspace_id, email),
  check (email = lower(btrim(email)) and email like '%@%')
);
alter table baze_private.workspace_access_provisions enable row level security;
revoke all on baze_private.workspace_access_provisions from public, anon, authenticated;

insert into baze_private.workspace_access_provisions(workspace_id, email, role)
select m.workspace_id, lower(u.email), m.role
from public.baze_workspace_members m
join auth.users u on u.id = m.user_id
where m.role = 'admin' and u.email is not null
on conflict (workspace_id, email) do nothing;

-- Seed the two requested administrators for each existing Baze workspace. The
-- Auth trigger below links them when their administrator-generated invite is
-- accepted, and the backfill handles accounts that already exist.
insert into baze_private.workspace_access_provisions(workspace_id, email, role)
select w.id, seed.email, 'admin'
from public.baze_workspaces w
cross join (values ('cmuthoni@onfonmedia.com'), ('gsemo@onfonmedia.com')) as seed(email)
where exists (
  select 1 from public.baze_workspace_members current_member
  join auth.users current_admin on current_admin.id = current_member.user_id
  where current_member.workspace_id = w.id
    and lower(current_admin.email) = 'pkariuki@onfonmedia.com'
    and current_member.role = 'admin'
)
on conflict (workspace_id, email) do update set role = excluded.role;

insert into public.baze_workspace_members(workspace_id, user_id, role)
select p.workspace_id, u.id, p.role
from baze_private.workspace_access_provisions p
join auth.users u on lower(u.email) = p.email
on conflict (workspace_id, user_id) do update set role = excluded.role;

-- Keep both the direct table policy and the save RPC restricted to admins.
drop policy if exists workspace_write on public.baze_workspaces;
create policy workspace_write on public.baze_workspaces for update to authenticated
using (exists (
  select 1 from public.baze_workspace_members m
  where m.workspace_id = id and m.user_id = (select auth.uid()) and m.role = 'admin'
)) with check (exists (
  select 1 from public.baze_workspace_members m
  where m.workspace_id = id and m.user_id = (select auth.uid()) and m.role = 'admin'
));

create or replace function public.baze_save_workspace(workspace_id uuid, expected_revision integer, next_payload jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved_revision integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_save_workspace.workspace_id
      and m.user_id = auth.uid() and m.role = 'admin'
  ) then raise exception 'Administrator access is required to change this workspace'; end if;
  update public.baze_workspaces set payload = next_payload
    where id = workspace_id and revision = expected_revision returning revision into saved_revision;
  if saved_revision is null then raise exception 'Workspace changed in another session. Back up changes and reload.'; end if;
  return saved_revision;
end $$;
revoke all on function public.baze_save_workspace(uuid, integer, jsonb) from public, anon;
grant execute on function public.baze_save_workspace(uuid, integer, jsonb) to authenticated;

-- Account creation through Supabase Auth attaches only explicitly provisioned
-- email addresses; arbitrary sign-ups never become workspace members.
create or replace function baze_private.attach_provisioned_workspace_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null then return new; end if;
  insert into public.baze_workspace_members(workspace_id, user_id, role)
  select p.workspace_id, new.id, p.role
  from baze_private.workspace_access_provisions p
  where p.email = lower(new.email)
  on conflict (workspace_id, user_id) do update set role = excluded.role;
  return new;
end $$;
revoke all on function baze_private.attach_provisioned_workspace_user() from public, anon, authenticated;
drop trigger if exists attach_provisioned_workspace_user on auth.users;
drop trigger if exists sync_provisioned_workspace_email on auth.users;
create trigger attach_provisioned_workspace_user
after insert on auth.users
for each row execute function baze_private.attach_provisioned_workspace_user();
create trigger sync_provisioned_workspace_email
after update of email on auth.users
for each row execute function baze_private.attach_provisioned_workspace_user();

-- Administrators can add, change, and list explicit workspace access
-- provisions. A pending provision does not create an Auth account or send mail.
create or replace function public.baze_provision_workspace_access(workspace_id uuid, member_email text, access_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare normalized_email text := lower(btrim(member_email));
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_provision_workspace_access.workspace_id
      and m.user_id = auth.uid() and m.role = 'admin'
  ) then raise exception 'Administrator access is required to manage workspace access'; end if;
  if normalized_email = '' or normalized_email not like '%@%' or access_role not in ('admin', 'view_only') then
    raise exception 'Enter a valid email and choose admin or view-only access';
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

create or replace function public.baze_list_workspace_access(workspace_id uuid)
returns table(member_email text, access_role text, account_status text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_list_workspace_access.workspace_id
      and m.user_id = auth.uid() and m.role = 'admin'
  ) then raise exception 'Administrator access is required to view workspace access'; end if;
  return query
  select p.email, p.role,
    case when u.id is null then 'Invitation needed' else 'Account active' end
  from baze_private.workspace_access_provisions p
  left join auth.users u on lower(u.email) = p.email
  where p.workspace_id = baze_list_workspace_access.workspace_id
  order by p.email;
end $$;
revoke all on function public.baze_list_workspace_access(uuid) from public, anon;
grant execute on function public.baze_list_workspace_access(uuid) to authenticated;

commit;
