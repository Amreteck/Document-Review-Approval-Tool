-- DocFlow database for Supabase.
-- Run this once in your project's SQL Editor (Dashboard > SQL Editor > New query).
-- It is safe to run again: existing tables and policies are replaced, data is kept.
--
-- Model: one shared workspace. Every signed-in user can read every document,
-- task, comment and audit entry. Writes are limited by the policies below.
-- Each record is stored whole in a jsonb "data" column (the same shape the app
-- uses in the browser); the columns used by policies are generated from it.

-- ---------- profiles (one per auth user) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  role text not null default 'Author' check (role in ('Author', 'Reviewer', 'Approver', 'Admin')),
  department text not null default '',
  created_at timestamptz not null default now()
);
-- Names must be unique: e-signatures are checked against the typed name.
create unique index if not exists profiles_name_lower_key on public.profiles (lower(name));

-- Creates the profile when someone signs up. Sign-up can only choose
-- Author, Reviewer or Approver; Admin is granted by running SQL (see README).
create schema if not exists private;
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  r text := meta ->> 'role';
begin
  if r is null or r not in ('Author', 'Reviewer', 'Approver') then
    r := 'Author';
  end if;
  insert into public.profiles (id, name, username, role, department)
  values (
    new.id,
    coalesce(nullif(trim(meta ->> 'name'), ''), split_part(new.email, '@', 1)),
    lower(coalesce(nullif(trim(meta ->> 'username'), ''), 'user_' || substr(new.id::text, 1, 8))),
    r,
    coalesce(meta ->> 'department', '')
  );
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------- records ----------
create table if not exists public.documents (
  id text primary key,
  data jsonb not null,
  owner_id text generated always as (data ->> 'ownerId') stored,
  number text generated always as (data ->> 'number') stored unique,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id text primary key,
  data jsonb not null,
  doc_id text generated always as (data ->> 'docId') stored,
  user_id text generated always as (data ->> 'userId') stored,
  assigned_by text generated always as (data ->> 'assignedBy') stored,
  round text generated always as (data ->> 'round') stored,
  created_at timestamptz not null default now()
);
create index if not exists tasks_doc_id_idx on public.tasks (doc_id);
create index if not exists tasks_round_idx on public.tasks (round);
create index if not exists tasks_user_id_idx on public.tasks (user_id);

create table if not exists public.comments (
  id text primary key,
  data jsonb not null,
  user_id text generated always as (data ->> 'userId') stored,
  created_at timestamptz not null default now()
);

create table if not exists public.audit (
  id text primary key,
  data jsonb not null,
  user_id text generated always as (data ->> 'userId') stored,
  created_at timestamptz not null default now()
);

-- Document numbers (DOC-0001, ...) come from one shared counter.
create sequence if not exists public.doc_number_seq;
create or replace function public.next_doc_number()
returns bigint
language sql
security invoker
set search_path = ''
as $$ select nextval('public.doc_number_seq') $$;

-- ---------- access ----------
revoke all on public.profiles, public.documents, public.tasks, public.comments, public.audit from anon;
grant select on public.profiles to authenticated;
grant select, insert, update on public.documents, public.tasks to authenticated;
grant select, insert on public.comments, public.audit to authenticated;
grant usage on sequence public.doc_number_seq to authenticated;
revoke all on function public.next_doc_number() from public, anon;
grant execute on function public.next_doc_number() to authenticated;

alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.tasks enable row level security;
alter table public.comments enable row level security;
alter table public.audit enable row level security;

-- Profiles: everyone signed in can see who is who. Nobody can edit them
-- through the API (the sign-up trigger creates them).
drop policy if exists "Signed-in users read profiles" on public.profiles;
create policy "Signed-in users read profiles" on public.profiles
  for select to authenticated using (true);

-- Documents: shared reading. You create documents as yourself. A document can
-- be changed by its owner, an Admin, or someone with a task on it (reviewers
-- and approvers move it through the workflow).
drop policy if exists "Signed-in users read documents" on public.documents;
create policy "Signed-in users read documents" on public.documents
  for select to authenticated using (true);

drop policy if exists "Create own documents" on public.documents;
create policy "Create own documents" on public.documents
  for insert to authenticated
  with check (owner_id = (select auth.uid())::text);

drop policy if exists "Owner, admin or assignee updates documents" on public.documents;
create policy "Owner, admin or assignee updates documents" on public.documents
  for update to authenticated
  using (
    owner_id = (select auth.uid())::text
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin')
    or exists (select 1 from public.tasks t where t.doc_id = documents.id and t.user_id = (select auth.uid())::text)
  )
  with check (
    owner_id = (select auth.uid())::text
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin')
    or exists (select 1 from public.tasks t where t.doc_id = documents.id and t.user_id = (select auth.uid())::text)
  );

-- Tasks: you assign tasks as yourself. A task can be changed by its assignee,
-- the person who assigned it, the document owner, an Admin, or another
-- assignee in the same round (one rejection cancels the other approvals).
drop policy if exists "Signed-in users read tasks" on public.tasks;
create policy "Signed-in users read tasks" on public.tasks
  for select to authenticated using (true);

drop policy if exists "Assign tasks as yourself" on public.tasks;
create policy "Assign tasks as yourself" on public.tasks
  for insert to authenticated
  with check (assigned_by = (select auth.uid())::text);

drop policy if exists "Involved users update tasks" on public.tasks;
create policy "Involved users update tasks" on public.tasks
  for update to authenticated
  using (
    user_id = (select auth.uid())::text
    or assigned_by = (select auth.uid())::text
    or exists (select 1 from public.documents d where d.id = tasks.doc_id and d.owner_id = (select auth.uid())::text)
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin')
    or exists (select 1 from public.tasks t2 where t2.round = tasks.round and t2.user_id = (select auth.uid())::text)
  )
  with check (
    user_id = (select auth.uid())::text
    or assigned_by = (select auth.uid())::text
    or exists (select 1 from public.documents d where d.id = tasks.doc_id and d.owner_id = (select auth.uid())::text)
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin')
    or exists (select 1 from public.tasks t2 where t2.round = tasks.round and t2.user_id = (select auth.uid())::text)
  );

-- Comments and audit entries: shared reading, written only as yourself, and
-- never changed or deleted through the API.
drop policy if exists "Signed-in users read comments" on public.comments;
create policy "Signed-in users read comments" on public.comments
  for select to authenticated using (true);

drop policy if exists "Comment as yourself" on public.comments;
create policy "Comment as yourself" on public.comments
  for insert to authenticated
  with check (user_id = (select auth.uid())::text);

drop policy if exists "Signed-in users read audit" on public.audit;
create policy "Signed-in users read audit" on public.audit
  for select to authenticated using (true);

drop policy if exists "Log as yourself" on public.audit;
create policy "Log as yourself" on public.audit
  for insert to authenticated
  with check (user_id = (select auth.uid())::text);

-- ---------- file storage ----------
-- Private bucket. Signed-in users can read every file and upload new ones.
-- Files cannot be replaced or deleted through the API.
insert into storage.buckets (id, name, public)
values ('docflow-files', 'docflow-files', false)
on conflict (id) do nothing;

drop policy if exists "DocFlow signed-in users read files" on storage.objects;
create policy "DocFlow signed-in users read files" on storage.objects
  for select to authenticated using (bucket_id = 'docflow-files');

drop policy if exists "DocFlow signed-in users upload files" on storage.objects;
create policy "DocFlow signed-in users upload files" on storage.objects
  for insert to authenticated with check (bucket_id = 'docflow-files');
