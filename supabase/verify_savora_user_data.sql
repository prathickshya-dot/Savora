-- Read-only checks for the Savora migration. Run in the Supabase SQL Editor.

-- Required tables and columns.
select expected.table_name,
       expected.column_name,
(columns.column_name is not null) as object_exists
from (
  values
    ('profiles', 'id'),
    ('profiles', 'display_name'),
    ('profiles', 'created_at'),
    ('profiles', 'updated_at'),
    ('savora_user_data', 'user_id'),
    ('savora_user_data', 'data'),
    ('savora_user_data', 'revision'),
    ('savora_user_data', 'updated_at')
) as expected(table_name, column_name)
left join information_schema.columns as columns
  on columns.table_schema = 'public'
 and columns.table_name = expected.table_name
 and columns.column_name = expected.column_name
order by expected.table_name, expected.column_name;

-- RLS must be enabled. Forced RLS is not part of this migration.
select expected.table_name,
       coalesce(class.relrowsecurity, false) as rls_enabled,
       coalesce(class.relforcerowsecurity, false) as rls_forced
from (values ('profiles'), ('savora_user_data')) as expected(table_name)
left join pg_namespace as namespace on namespace.nspname = 'public'
left join pg_class as class
  on class.relnamespace = namespace.oid
 and class.relname = expected.table_name
order by expected.table_name;

-- Confirm each migration-owned policy exists with its command and owner check.
select expected.table_name,
       expected.policy_name,
       policies.policyname is not null as object_exists,
       policies.permissive,
       policies.roles,
       policies.cmd,
       policies.qual,
       policies.with_check
from (
  values
    ('profiles', 'Profiles are readable by their owner'),
    ('profiles', 'Profiles are editable by their owner'),
    ('savora_user_data', 'Users can read only their own Savora data'),
    ('savora_user_data', 'Users can create only their own Savora data'),
    ('savora_user_data', 'Users can update only their own Savora data')
) as expected(table_name, policy_name)
left join pg_policies as policies
  on policies.schemaname = 'public'
 and policies.tablename = expected.table_name
 and policies.policyname = expected.policy_name
order by expected.table_name, expected.policy_name;

-- Confirm the required validation constraints.
select expected.table_name,
       expected.constraint_name,
       constraints.oid is not null as object_exists,
       pg_get_constraintdef(constraints.oid) as definition
from (
  values
    ('profiles', 'profiles_display_name_length'),
    ('savora_user_data', 'savora_user_data_is_object'),
    ('savora_user_data', 'savora_user_data_has_collections'),
    ('savora_user_data', 'savora_user_data_revision_positive')
) as expected(table_name, constraint_name)
left join pg_namespace as namespace on namespace.nspname = 'public'
left join pg_class as class
  on class.relnamespace = namespace.oid
 and class.relname = expected.table_name
left join pg_constraint as constraints
  on constraints.conrelid = class.oid
 and constraints.conname = expected.constraint_name
order by expected.table_name, expected.constraint_name;

-- Confirm functions and their security/search_path settings.
select expected.function_name,
       p.oid is not null as object_exists,
       p.oid::regprocedure as function_identity,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from (values ('create_savora_profile'), ('touch_savora_user_data')) as expected(function_name)
left join pg_namespace as n on n.nspname = 'public'
left join pg_proc as p
  on p.pronamespace = n.oid
 and p.proname = expected.function_name
order by expected.function_name;

-- Confirm migration-owned triggers exist, are enabled and reference the expected function.
select expected.table_name,
       expected.trigger_name,
       triggers.oid is not null as object_exists,
       triggers.tgenabled as enabled_state,
       pg_get_triggerdef(triggers.oid) as definition
from (
  values
    ('auth', 'users', 'on_auth_user_created_savora_profile'),
    ('public', 'savora_user_data', 'touch_savora_user_data_updated_at')
) as expected(schema_name, table_name, trigger_name)
left join pg_namespace as namespace on namespace.nspname = expected.schema_name
left join pg_class as class
  on class.relnamespace = namespace.oid
 and class.relname = expected.table_name
left join pg_trigger as triggers
  on triggers.tgrelid = class.oid
 and triggers.tgname = expected.trigger_name
 and not triggers.tgisinternal
order by expected.table_name, expected.trigger_name;

-- Confirm the index is valid and on the expected column.
select to_regclass('public.savora_user_data_updated_at_idx') as index_name,
       pg_index.indexrelid is not null as object_exists,
       coalesce(pg_index.indisvalid, false) as is_valid,
       pg_get_indexdef(pg_index.indexrelid) as definition
from (select 1) as expected
left join pg_index
  on pg_index.indexrelid = to_regclass('public.savora_user_data_updated_at_idx');

-- Confirm realtime publication membership and replica identity.
select expected.publication_name,
       publication.pubname is not null as publication_exists,
       publication_tables.schemaname,
       publication_tables.tablename,
       publication_tables.tablename is not null as table_is_member,
       class.relreplident as replica_identity
from (values ('supabase_realtime')) as expected(publication_name)
left join pg_publication as publication
  on publication.pubname = expected.publication_name
left join pg_publication_tables as publication_tables
  on publication_tables.pubname = publication.pubname
 and publication_tables.schemaname = 'public'
 and publication_tables.tablename = 'savora_user_data'
left join pg_class as class
  on class.oid = to_regclass('public.savora_user_data');

-- Confirm authenticated has the table privileges the app needs; RLS still controls row access.
select expected.table_name,
       expected.privilege,
       to_regclass(format('public.%I', expected.table_name)) is not null as table_exists,
       has_table_privilege(
         'authenticated',
         to_regclass(format('public.%I', expected.table_name)),
         expected.privilege
       ) as granted
from (
  values
    ('profiles', 'SELECT'),
    ('savora_user_data', 'SELECT'),
    ('savora_user_data', 'INSERT'),
    ('savora_user_data', 'UPDATE')
) as expected(table_name, privilege)
order by expected.table_name, expected.privilege;
