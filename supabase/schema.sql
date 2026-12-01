-- Application schema. Applied migrations are tracked under supabase/migrations/.
-- Team membership is provisioned by a database administrator, never by the browser.
begin;
create schema if not exists baze_private;
revoke all on schema baze_private from public, anon, authenticated;

create table public.baze_workspaces (
  id uuid primary key default gen_random_uuid(),
  payload jsonb not null,
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  constraint workspace_shape check ((
    payload ?& array['schemaVersion','providers','titles','imports','monthlyPools','events','statements']
    and payload->>'schemaVersion' = '1'
    and jsonb_typeof(payload->'providers') = 'array'
    and jsonb_typeof(payload->'titles') = 'array'
    and jsonb_typeof(payload->'imports') = 'array'
    and jsonb_typeof(payload->'monthlyPools') = 'object'
    and jsonb_typeof(payload->'events') = 'array'
    and jsonb_typeof(payload->'statements') = 'array'
  ) is true)
);
create table public.baze_workspace_members (
  workspace_id uuid not null references public.baze_workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin', 'editor', 'view_only')),
  primary key (user_id, workspace_id)
);
create index baze_workspace_members_workspace_idx on public.baze_workspace_members(workspace_id);
create table public.baze_workbook_history (
  workspace_id uuid primary key references public.baze_workspaces(id) on delete cascade,
  payload jsonb not null check ((jsonb_typeof(payload->'sections') = 'array') is true)
);
create table baze_private.workspace_revisions (
  workspace_id uuid not null,
  revision integer not null,
  actor_id uuid,
  saved_at timestamptz not null default now(),
  payload jsonb not null,
  primary key (workspace_id, revision)
);
alter table public.baze_workspaces enable row level security;
alter table public.baze_workspace_members enable row level security;
alter table public.baze_workbook_history enable row level security;
alter table baze_private.workspace_revisions enable row level security;
revoke all on public.baze_workspaces, public.baze_workspace_members, public.baze_workbook_history from anon, authenticated;
grant select on public.baze_workspaces, public.baze_workspace_members, public.baze_workbook_history to authenticated;
create policy own_membership on public.baze_workspace_members for select to authenticated using (user_id = (select auth.uid()));
create policy workspace_read on public.baze_workspaces for select to authenticated using (
  exists (select 1 from public.baze_workspace_members m where m.workspace_id = id and m.user_id = (select auth.uid()))
);
create policy workspace_write on public.baze_workspaces for update to authenticated using (
  exists (select 1 from public.baze_workspace_members m where m.workspace_id = id and m.user_id = (select auth.uid()) and m.role in ('admin', 'editor'))
) with check (
  exists (select 1 from public.baze_workspace_members m where m.workspace_id = id and m.user_id = (select auth.uid()) and m.role in ('admin', 'editor'))
);
create policy history_read on public.baze_workbook_history for select to authenticated using (
  exists (select 1 from public.baze_workspace_members m where m.workspace_id = baze_workbook_history.workspace_id and m.user_id = (select auth.uid()))
);

-- Internal trigger preserves reviewed statement inputs and append-only server snapshots.
create function baze_private.capture_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare previous_statement jsonb; next_statement jsonb;
begin
  if auth.uid() is null and current_setting('role', true) in ('anon','authenticated') then
    raise exception 'A signed-in workspace member is required';
  end if;
  if (jsonb_typeof(new.payload->'statements') = 'array') is not true then
    raise exception 'Statements must be an array';
  end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s
    where jsonb_typeof(s->'id') is distinct from 'string' or coalesce(s->>'id','') = ''
      or coalesce(s->>'status','') not in ('reviewed','paid')
      or jsonb_typeof(s->'recordKeys') is distinct from 'array') then
    raise exception 'Invalid statement identity, status or consumption identities';
  end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s group by s->>'id' having count(*) > 1) then
    raise exception 'Duplicate statement IDs';
  end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s
    where s->>'status' = 'paid' and (coalesce(btrim(s->>'paymentReference'),'') = '' or coalesce(s->>'paidAt','') = '')) then
    raise exception 'Payment reference and date required';
  end if;
  if exists (select 1 from jsonb_array_elements(new.payload->'statements') s,
      lateral jsonb_array_elements_text(s->'recordKeys') k
    where s->>'status' = 'paid' group by k.value having count(distinct s->>'id') > 1) then
    raise exception 'Consumption already appears in another paid statement';
  end if;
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
create trigger capture_workspace_revision before insert or update on public.baze_workspaces for each row execute function baze_private.capture_revision();

-- Security-definer RPC verifies caller membership and role before writing.
create function public.baze_save_workspace(workspace_id uuid, expected_revision integer, next_payload jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved_revision integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.baze_workspace_members m
    where m.workspace_id = baze_save_workspace.workspace_id and m.user_id = auth.uid() and m.role in ('admin', 'editor')
  ) then raise exception 'A signed-in workspace member is required'; end if;
  update public.baze_workspaces set payload = next_payload
    where id = workspace_id and revision = expected_revision returning revision into saved_revision;
  if saved_revision is null then raise exception 'Workspace changed in another session or access was revoked. Back up changes and reload.'; end if;
  return saved_revision;
end $$;
revoke all on function public.baze_save_workspace(uuid, integer, jsonb) from public, anon;
grant execute on function public.baze_save_workspace(uuid, integer, jsonb) to authenticated;

-- Private allowlist for user access. All role changes go through authenticated,
-- admin-checked RPCs; user metadata never determines permissions.
create table baze_private.workspace_access_provisions (
  workspace_id uuid not null references public.baze_workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'editor', 'view_only')),
  provisioned_at timestamptz not null default now(),
  primary key (workspace_id, email),
  check (email = lower(btrim(email)) and email like '%@%')
);
alter table baze_private.workspace_access_provisions enable row level security;
revoke all on baze_private.workspace_access_provisions from public, anon, authenticated;

insert into baze_private.workspace_access_provisions(workspace_id, email, role)
select m.workspace_id, lower(u.email), m.role from public.baze_workspace_members m
join auth.users u on u.id=m.user_id where m.role='admin' and u.email is not null
on conflict (workspace_id, email) do nothing;
insert into public.baze_workspace_members(workspace_id, user_id, role)
select p.workspace_id, u.id, p.role from baze_private.workspace_access_provisions p
join auth.users u on lower(u.email)=p.email
on conflict (workspace_id, user_id) do update set role=excluded.role;

create or replace function baze_private.attach_provisioned_workspace_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null then return new; end if;
  insert into public.baze_workspace_members(workspace_id,user_id,role)
  select p.workspace_id,new.id,p.role from baze_private.workspace_access_provisions p where p.email=lower(new.email)
  on conflict (workspace_id,user_id) do update set role=excluded.role;
  return new;
end $$;
revoke all on function baze_private.attach_provisioned_workspace_user() from public,anon,authenticated;
create trigger attach_provisioned_workspace_user after insert on auth.users
for each row execute function baze_private.attach_provisioned_workspace_user();
create trigger sync_provisioned_workspace_email after update of email on auth.users
for each row execute function baze_private.attach_provisioned_workspace_user();

create or replace function public.baze_provision_workspace_access(workspace_id uuid, member_email text, access_role text)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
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
  on conflict on constraint workspace_access_provisions_pkey do update
  set role = excluded.role, provisioned_at = now();

  insert into public.baze_workspace_members(workspace_id, user_id, role)
  select baze_provision_workspace_access.workspace_id, u.id, access_role
  from auth.users u where lower(u.email) = normalized_email
  on conflict on constraint baze_workspace_members_pkey do update
  set role = excluded.role;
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

create or replace function public.baze_list_workspace_access(workspace_id uuid)
returns table(member_email text, access_role text, account_status text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.baze_workspace_members m
    where m.workspace_id=baze_list_workspace_access.workspace_id and m.user_id=auth.uid() and m.role='admin')
  then raise exception 'Administrator access is required to view workspace access'; end if;
  return query select p.email,p.role,case when u.id is null then 'Invitation needed' else 'Account active' end
  from baze_private.workspace_access_provisions p left join auth.users u on lower(u.email)=p.email
  where p.workspace_id=baze_list_workspace_access.workspace_id order by p.email;
end $$;
revoke all on function public.baze_list_workspace_access(uuid) from public,anon;
grant execute on function public.baze_list_workspace_access(uuid) to authenticated;
commit;
