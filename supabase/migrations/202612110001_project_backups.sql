create table public.project_backups (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id text not null check (char_length(project_id) between 1 and 128),
  project jsonb not null check (jsonb_typeof(project) = 'object'),
  backed_up_at timestamptz not null default now(),
  primary key (owner_id, project_id)
);

alter table public.project_backups enable row level security;
revoke all on table public.project_backups from anon, authenticated;
grant select, insert, update, delete on table public.project_backups to authenticated;

create policy "Read own project backups" on public.project_backups
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Create own project backups" on public.project_backups
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Update own project backups" on public.project_backups
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "Delete own project backups" on public.project_backups
  for delete to authenticated using ((select auth.uid()) = owner_id);
