begin;

create table if not exists public.savora_receipt_imports (
  user_id uuid not null references auth.users (id) on delete cascade,
  fingerprint text not null,
  purchase_date date,
  total numeric(12, 2),
  item_count integer not null check (item_count between 1 and 80),
  imported_at timestamptz not null default now(),
  primary key (user_id, fingerprint),
  constraint savora_receipt_fingerprint_sha256 check (fingerprint ~ '^[a-f0-9]{64}$'),
  constraint savora_receipt_total_nonnegative check (total is null or total >= 0)
);

alter table public.savora_receipt_imports enable row level security;
revoke all on table public.savora_receipt_imports from public, anon, authenticated;
grant select on table public.savora_receipt_imports to authenticated;

drop policy if exists "Users can read only their own receipt imports" on public.savora_receipt_imports;
create policy "Users can read only their own receipt imports"
  on public.savora_receipt_imports for select
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.savora_import_receipt(
  p_fingerprint text,
  p_expected_revision bigint,
  p_data jsonb,
  p_purchase_date date,
  p_total numeric,
  p_item_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_revision bigint;
  v_inserted integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid receipt fingerprint' using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'Invalid expected revision' using errcode = '22023';
  end if;
  if p_item_count is null or p_item_count < 1 or p_item_count > 80 then
    raise exception 'Invalid receipt item count' using errcode = '22023';
  end if;
  if p_total is not null and p_total < 0 then
    raise exception 'Invalid receipt total' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object'
    or jsonb_typeof(p_data -> 'inventory') is distinct from 'array'
    or jsonb_typeof(p_data -> 'shopping') is distinct from 'array'
    or jsonb_typeof(p_data -> 'expenses') is distinct from 'array'
    or jsonb_typeof(p_data -> 'budget') is distinct from 'number' then
    raise exception 'Invalid Savora data document' using errcode = '22023';
  end if;

  insert into public.savora_receipt_imports (user_id, fingerprint, purchase_date, total, item_count)
  values (v_user_id, p_fingerprint, p_purchase_date, p_total, p_item_count)
  on conflict (user_id, fingerprint) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('status', 'duplicate');
  end if;

  if p_expected_revision = 0 then
    insert into public.savora_user_data (user_id, data, revision)
    values (v_user_id, p_data, 1)
    on conflict (user_id) do nothing
    returning revision into v_revision;
  else
    update public.savora_user_data
    set data = p_data, revision = p_expected_revision + 1
    where user_id = v_user_id and revision = p_expected_revision
    returning revision into v_revision;
  end if;
  if v_revision is null then
    raise exception 'Savora data changed; reload and retry the receipt import' using errcode = '40001';
  end if;

  return jsonb_build_object('status', 'saved', 'revision', v_revision);
end;
$$;

revoke all on function public.savora_import_receipt(text, bigint, jsonb, date, numeric, integer) from public, anon;
grant execute on function public.savora_import_receipt(text, bigint, jsonb, date, numeric, integer) to authenticated;

commit;
