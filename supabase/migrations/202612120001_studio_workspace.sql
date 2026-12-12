begin;
create table public.studio_preferences (
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  key text not null check (key in ('dictionary','ehs.pref.spokenLanguage','ehs.pref.scriptOutput','ehs.user_presets.v2','ehs.lower_third_presets.v2','ehs.favorite_presets.v2','ehs.brand_colors.v2')),
  value text not null check (octet_length(value) <= 2000000),
  primary key (owner_id,key)
);
alter table public.studio_preferences enable row level security;
grant select, insert, update, delete on public.studio_preferences to authenticated;
create policy studio_own_preferences on public.studio_preferences for all to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table public.project_versions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  project jsonb not null,
  saved_at timestamptz not null default now(),
  foreign key (owner_id,project_id) references public.project_backups(owner_id,project_id) on delete cascade
);
create index project_versions_history on public.project_versions(owner_id,project_id,id desc);
alter table public.project_versions enable row level security;
grant select on public.project_versions to authenticated;
create policy studio_read_versions on public.project_versions for select to authenticated
using (owner_id = (select auth.uid()));

create function public.studio_keep_newer_backup() returns trigger language plpgsql
set search_path = '' as $$
begin
  if jsonb_typeof(new.project->'updatedAt') = 'number'
     and jsonb_typeof(old.project->'updatedAt') = 'number'
     and (new.project->>'updatedAt')::numeric < (old.project->>'updatedAt')::numeric then
    return old;
  end if;
  return new;
end;
$$;
create trigger studio_keep_newer_backup before update on public.project_backups
for each row execute function public.studio_keep_newer_backup();

create function public.studio_checkpoint() returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if (tg_op = 'UPDATE' and (new.project - 'updatedAt') = (old.project - 'updatedAt')) then
    return new;
  end if;
  if tg_op = 'UPDATE' and not exists (
    select 1 from public.project_versions where owner_id=new.owner_id and project_id=new.project_id
  ) then
    insert into public.project_versions(owner_id,project_id,project,saved_at)
      values(old.owner_id,old.project_id,old.project,old.backed_up_at);
  end if;
  insert into public.project_versions(owner_id,project_id,project)
  values(new.owner_id,new.project_id,new.project);
  delete from public.project_versions
  where owner_id=new.owner_id and project_id=new.project_id and id in (
    select id from public.project_versions where owner_id=new.owner_id and project_id=new.project_id order by id desc offset 25
  );
  return new;
end;
$$;
revoke all on function public.studio_checkpoint() from public;
create trigger studio_checkpoint after insert or update on public.project_backups
for each row execute function public.studio_checkpoint();

insert into storage.buckets(id,name,public,file_size_limit)
values ('studio-media','studio-media',false,50000000);

create function public.studio_account_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.users where id = auth.uid());
$$;
revoke all on function public.studio_account_active() from public;
grant execute on function public.studio_account_active() to authenticated;
create policy studio_private_media on storage.objects for all to authenticated
using (bucket_id='studio-media' and (storage.foldername(name))[1]=(select auth.uid())::text and (select public.studio_account_active()))
with check (bucket_id='studio-media' and (storage.foldername(name))[1]=(select auth.uid())::text and (select public.studio_account_active()));

create function public.studio_delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare account uuid := auth.uid();
begin
  if account is null then raise exception 'Sign in required'; end if;
  if exists(select 1 from storage.objects where owner_id=account::text or
      (bucket_id='studio-media' and (storage.foldername(name))[1]=account::text)) then
    raise exception 'Remove your stored media before deleting your account';
  end if;
  delete from auth.users where id=account;
end;
$$;
revoke all on function public.studio_delete_account() from public;
grant execute on function public.studio_delete_account() to authenticated;
commit;
