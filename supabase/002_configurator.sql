-- =====================================================================
--  Configurator — Supabase setup (can be run again safely)
--  Run 001_accounts.sql first (it is the same as the spare parts portal's setup;
--  if the portal already uses this Supabase project, it is already done).
--  Supabase project → SQL Editor → New query → paste → Run
--
--  • configurator_data          all products, steps, options, rules (one row "main")
--  • configurator_data_history  the last 30 saved versions (automatic backup)
--  • bucket "configurator"      PRIVATE storage for your own drawings and pictures
--  Rules: without login nothing is visible; approved accounts read;
--         only the Administrator (or a role with the right "configurator.edit") saves and uploads.
-- =====================================================================

create table if not exists public.configurator_data (
  id         text primary key,
  data       jsonb not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.configurator_data enable row level security;

drop policy if exists "cfg: members read" on public.configurator_data;
drop policy if exists "cfg: editors save" on public.configurator_data;
drop policy if exists "cfg: editors create" on public.configurator_data;
create policy "cfg: members read" on public.configurator_data for select to authenticated using (public.my_role() is not null);
create policy "cfg: editors save" on public.configurator_data for update to authenticated
  using (public.has_right('configurator.edit')) with check (public.has_right('configurator.edit'));
create policy "cfg: editors create" on public.configurator_data for insert to authenticated with check (public.has_right('configurator.edit'));

-- save with a version check: if someone else saved in between, the save is refused (no silent overwrite)
create or replace function public.save_configurator_data(p_id text, p_data jsonb, p_version bigint) returns bigint
  language plpgsql security invoker set search_path = public
as $$
declare v bigint;
begin
  update public.configurator_data set data = p_data, version = version + 1, updated_at = now(), updated_by = auth.uid()
   where id = p_id and version = p_version
   returning version into v;
  if v is null then raise exception 'CONFLICT: the products were changed somewhere else — reload the page first' using errcode = 'P0001'; end if;
  return v;
end $$;
revoke all on function public.save_configurator_data(text, jsonb, bigint) from public, anon;
grant execute on function public.save_configurator_data(text, jsonb, bigint) to authenticated;

-- automatic backup: the last 30 versions
create table if not exists public.configurator_data_history (
  hid      bigserial primary key,
  data_id  text not null,
  version  bigint not null,
  data     jsonb not null,
  saved_at timestamptz not null default now(),
  saved_by uuid
);
alter table public.configurator_data_history enable row level security;
drop policy if exists "cfg history: admin reads" on public.configurator_data_history;
create policy "cfg history: admin reads" on public.configurator_data_history for select to authenticated using (public.my_role() = 'admin');
create or replace function public.keep_configurator_history() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  insert into public.configurator_data_history (data_id, version, data, saved_by) values (old.id, old.version, old.data, old.updated_by);
  delete from public.configurator_data_history
   where data_id = old.id and hid not in (select hid from public.configurator_data_history where data_id = old.id order by hid desc limit 30);
  return new;
end $$;
drop trigger if exists configurator_data_history_trg on public.configurator_data;
create trigger configurator_data_history_trg before update on public.configurator_data for each row execute function public.keep_configurator_history();

grant select, insert, update on public.configurator_data to authenticated;
grant select on public.configurator_data_history to authenticated;
revoke all on public.configurator_data, public.configurator_data_history from anon;

-- ---------- private file storage: your own drawings and pictures ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('configurator', 'configurator', false, 20971520)          -- private, max 20 MB per file
on conflict (id) do update set public = false, file_size_limit = 20971520;

drop policy if exists "cfg files: members read" on storage.objects;
drop policy if exists "cfg files: editors upload" on storage.objects;
drop policy if exists "cfg files: editors replace" on storage.objects;
drop policy if exists "cfg files: editors delete" on storage.objects;
create policy "cfg files: members read" on storage.objects for select to authenticated
  using (bucket_id = 'configurator' and public.my_role() is not null);
create policy "cfg files: editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'configurator' and public.has_right('configurator.edit'));
create policy "cfg files: editors replace" on storage.objects for update to authenticated
  using (bucket_id = 'configurator' and public.has_right('configurator.edit')) with check (bucket_id = 'configurator' and public.has_right('configurator.edit'));
create policy "cfg files: editors delete" on storage.objects for delete to authenticated
  using (bucket_id = 'configurator' and public.has_right('configurator.edit'));

-- =====================================================================
--  FIRST ADMINISTRATOR (after you have made your account on the configurator page):
--  change the e-mail and run only these lines
--
--  update public.members set role = 'admin', status = 'active', approved_at = now()
--   where email = 'YOUR-EMAIL-HERE';
-- =====================================================================
