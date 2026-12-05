begin;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_length check (char_length(display_name) <= 120)
);

alter table public.profiles enable row level security;

drop policy if exists "Profiles are readable by their owner" on public.profiles;
create policy "Profiles are readable by their owner"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Profiles are editable by their owner" on public.profiles;
create policy "Profiles are editable by their owner"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function public.create_savora_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_savora_profile on auth.users;
create trigger on_auth_user_created_savora_profile
  after insert on auth.users
  for each row execute procedure public.create_savora_profile();

create table if not exists public.savora_user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{"inventory":[],"shopping":[],"expenses":[],"budget":0}'::jsonb,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  constraint savora_user_data_is_object check (jsonb_typeof(data) = 'object'),
  constraint savora_user_data_has_collections check (
    jsonb_typeof(data -> 'inventory') = 'array'
    and jsonb_typeof(data -> 'shopping') = 'array'
    and jsonb_typeof(data -> 'expenses') = 'array'
    and jsonb_typeof(data -> 'budget') = 'number'
  ),
  constraint savora_user_data_revision_positive check (revision > 0)
);

alter table public.savora_user_data enable row level security;

drop policy if exists "Users can read only their own Savora data" on public.savora_user_data;
create policy "Users can read only their own Savora data"
  on public.savora_user_data for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create only their own Savora data" on public.savora_user_data;
create policy "Users can create only their own Savora data"
  on public.savora_user_data for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update only their own Savora data" on public.savora_user_data;
create policy "Users can update only their own Savora data"
  on public.savora_user_data for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.touch_savora_user_data()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists touch_savora_user_data_updated_at on public.savora_user_data;
create trigger touch_savora_user_data_updated_at
  before update on public.savora_user_data
  for each row execute procedure public.touch_savora_user_data();

create index if not exists savora_user_data_updated_at_idx
  on public.savora_user_data (updated_at desc);

alter table public.savora_user_data replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) then
    raise exception 'Required publication supabase_realtime does not exist';
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'savora_user_data'
  ) then
    alter publication supabase_realtime add table public.savora_user_data;
  end if;
end;
$$;

commit;
