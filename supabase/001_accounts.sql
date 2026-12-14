-- =====================================================================
--  Accounts and roles (same file as the spare parts portal — can be run again safely)
--  Supabase project → SQL Editor → New query → paste → Run
--
--  • roles               account types ("Administrator", "Sales", "Customer"…) with a list of rights
--  • members             everybody who has an account: pending → active (approved by an admin) or blocked
--  • portal_data         the portal's data;  portal_data_history: the last 20 saved versions
--  • bucket "portal"     PRIVATE file storage for drawings, photos and PDFs
--  Rules: without login nothing is visible; a new account sees nothing until an admin approves it
--  and gives it an account type; what each type may do is the list of rights of that type.
-- =====================================================================

-- ---------- account types and their rights ----------
create table if not exists public.roles (
  id         text primary key,
  name       text not null,
  rights     jsonb not null default '[]'::jsonb,   -- e.g. ["catalog.prices","catalog.pdf"]
  is_customer boolean not null default false,      -- accounts of this type are linked to a customer
  locked     boolean not null default false,       -- the Administrator type always has every right
  sort       int not null default 100
);
alter table public.roles enable row level security;

insert into public.roles (id, name, rights, is_customer, locked, sort) values
  ('admin', 'Administrator', '["*"]', false, true, 10),
  ('sales', 'Sales', '["catalog.prices","catalog.costs","catalog.stock","catalog.pdf","catalog.makepdf","tools.photosearch","order.create","orders.manage","admin.parts","admin.customers","admin.customers.edit","admin.revlog"]', false, false, 20),
  ('warehouse', 'Warehouse', '["catalog.prices","catalog.stock","catalog.pdf","catalog.makepdf","tools.photosearch","warehouse","admin.parts","admin.revlog"]', false, false, 30),
  ('accounting', 'Accounting', '["catalog.prices","catalog.costs","catalog.pdf","accounting","admin.parts","admin.customers","admin.revlog"]', false, false, 40),
  ('customer', 'Customer', '["catalog.prices","catalog.pdf","tools.photosearch","order.create"]', true, false, 50),
  ('viewer', 'Viewer (catalogue only)', '["catalog.pdf"]', false, false, 60)
on conflict (id) do nothing;

-- ---------- accounts ----------
create table if not exists public.members (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  name       text,
  role       text,
  created_at timestamptz not null default now()
);
alter table public.members drop constraint if exists members_role_check;
alter table public.members add column if not exists status text not null default 'pending';
alter table public.members add column if not exists company text;
alter table public.members add column if not exists phone text;
alter table public.members add column if not exists message text;          -- what the person wrote when asking for the account
alter table public.members add column if not exists customer_id text;
alter table public.members add column if not exists approved_at timestamptz;
alter table public.members add column if not exists approved_by uuid;
alter table public.members drop constraint if exists members_status_check;
alter table public.members add constraint members_status_check check (status in ('pending', 'active', 'blocked'));
alter table public.members enable row level security;

-- role of the signed-in user — only when the account is approved (active)
create or replace function public.my_role() returns text
  language sql stable security definer set search_path = public
as $$ select role from public.members where user_id = auth.uid() and status = 'active' $$;

-- does the signed-in user have this right?
create or replace function public.has_right(r text) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
  select 1 from public.members m join public.roles t on t.id = m.role
   where m.user_id = auth.uid() and m.status = 'active'
     and (t.locked or t.rights ? '*' or t.rights ? r)) $$;

revoke all on function public.my_role() from public, anon;
revoke all on function public.has_right(text) from public, anon;
grant execute on function public.my_role() to authenticated;
grant execute on function public.has_right(text) to authenticated;

-- a new sign-up automatically becomes a PENDING account (sees nothing until approved)
create or replace function public.on_new_user() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  insert into public.members (user_id, email, name, company, phone, message, status)
  values (new.id, new.email,
          left(new.raw_user_meta_data->>'name', 120), left(new.raw_user_meta_data->>'company', 120),
          left(new.raw_user_meta_data->>'phone', 40), left(new.raw_user_meta_data->>'message', 1000), 'pending')
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.on_new_user();

-- rules: everybody reads his own account; account managers see and approve all
drop policy if exists "members: own row or admin" on public.members;
drop policy if exists "members: admin manages" on public.members;
drop policy if exists "members: read own" on public.members;
drop policy if exists "members: managers" on public.members;
create policy "members: read own" on public.members for select to authenticated using (user_id = auth.uid());
create policy "members: managers" on public.members for all to authenticated
  using (public.has_right('admin.users')) with check (public.has_right('admin.users'));

drop policy if exists "roles: members read" on public.roles;
drop policy if exists "roles: managers" on public.roles;
create policy "roles: members read" on public.roles for select to authenticated using (public.my_role() is not null);
create policy "roles: managers" on public.roles for all to authenticated
  using (public.has_right('admin.users') and not locked) with check (public.has_right('admin.users') and not locked);

-- ---------- portal data ----------
create table if not exists public.portal_data (
  id         text primary key,
  data       jsonb not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.portal_data enable row level security;

drop policy if exists "data: members read" on public.portal_data;
drop policy if exists "data: staff save" on public.portal_data;
drop policy if exists "data: admin creates" on public.portal_data;
create policy "data: members read" on public.portal_data for select to authenticated using (public.my_role() is not null);
create policy "data: staff save" on public.portal_data for update to authenticated
  using (public.has_right('admin.drawings') or public.has_right('admin.parts.edit') or public.has_right('orders.manage') or public.has_right('warehouse') or public.has_right('accounting') or public.has_right('admin.customers.edit'))
  with check (public.has_right('admin.drawings') or public.has_right('admin.parts.edit') or public.has_right('orders.manage') or public.has_right('warehouse') or public.has_right('accounting') or public.has_right('admin.customers.edit'));
create policy "data: admin creates" on public.portal_data for insert to authenticated with check (public.has_right('admin.drawings'));

-- save with a version check: if someone else saved in between, the save is refused (no silent overwrite)
create or replace function public.save_portal_data(p_id text, p_data jsonb, p_version bigint) returns bigint
  language plpgsql security invoker set search_path = public
as $$
declare v bigint;
begin
  update public.portal_data set data = p_data, version = version + 1, updated_at = now(), updated_by = auth.uid()
   where id = p_id and version = p_version
   returning version into v;
  if v is null then raise exception 'CONFLICT: the data was changed by someone else — reload first' using errcode = 'P0001'; end if;
  return v;
end $$;
revoke all on function public.save_portal_data(text, jsonb, bigint) from public, anon;
grant execute on function public.save_portal_data(text, jsonb, bigint) to authenticated;

-- automatic backup: the last 20 versions
create table if not exists public.portal_data_history (
  hid      bigserial primary key,
  data_id  text not null,
  version  bigint not null,
  data     jsonb not null,
  saved_at timestamptz not null default now(),
  saved_by uuid
);
alter table public.portal_data_history enable row level security;
drop policy if exists "history: admin reads" on public.portal_data_history;
create policy "history: admin reads" on public.portal_data_history for select to authenticated using (public.my_role() = 'admin');

create or replace function public.keep_history() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  insert into public.portal_data_history (data_id, version, data, saved_by) values (old.id, old.version, old.data, old.updated_by);
  delete from public.portal_data_history
   where data_id = old.id and hid not in (select hid from public.portal_data_history where data_id = old.id order by hid desc limit 20);
  return new;
end $$;
drop trigger if exists portal_data_history_trg on public.portal_data;
create trigger portal_data_history_trg before update on public.portal_data for each row execute function public.keep_history();

-- ---------- table access: logged-in users only; the public key alone gets nothing ----------
grant usage on schema public to authenticated;
grant select, insert, update on public.portal_data to authenticated;
grant select, insert, update, delete on public.members to authenticated;
grant select, insert, update, delete on public.roles to authenticated;
grant select on public.portal_data_history to authenticated;
revoke all on public.portal_data, public.members, public.roles, public.portal_data_history from anon;

-- ---------- private file storage: drawings, photos, PDFs ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('portal', 'portal', false, 52428800)          -- private, max 50 MB per file
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "files: members read" on storage.objects;
drop policy if exists "files: admin uploads" on storage.objects;
drop policy if exists "files: admin replaces" on storage.objects;
drop policy if exists "files: admin deletes" on storage.objects;
create policy "files: members read" on storage.objects for select to authenticated
  using (bucket_id = 'portal' and public.my_role() is not null);
create policy "files: admin uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'portal' and public.has_right('admin.drawings'));
create policy "files: admin replaces" on storage.objects for update to authenticated
  using (bucket_id = 'portal' and public.has_right('admin.drawings')) with check (bucket_id = 'portal' and public.has_right('admin.drawings'));
create policy "files: admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'portal' and public.has_right('admin.drawings'));

-- =====================================================================
--  FIRST ADMINISTRATOR (after you have an account): change the e-mail, run only these lines
--
--  update public.members set role = 'admin', status = 'active', approved_at = now()
--   where email = 'YOUR-EMAIL-HERE';
-- =====================================================================
