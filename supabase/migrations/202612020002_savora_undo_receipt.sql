begin;

create or replace function public.savora_undo_receipt(
  p_fingerprint text,
  p_expected_revision bigint,
  p_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_revision bigint;
  v_current_data jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid receipt fingerprint' using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 1 then
    raise exception 'Invalid expected revision' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object'
    or jsonb_typeof(p_data -> 'inventory') is distinct from 'array'
    or jsonb_typeof(p_data -> 'shopping') is distinct from 'array'
    or jsonb_typeof(p_data -> 'expenses') is distinct from 'array'
    or jsonb_typeof(p_data -> 'receiptImports') is distinct from 'array' then
    raise exception 'Invalid Savora data document' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.savora_receipt_imports
    where user_id = v_user_id and fingerprint = p_fingerprint
  ) then
    raise exception 'Receipt import was not found' using errcode = 'P0002';
  end if;

  select revision, data
  into v_revision, v_current_data
  from public.savora_user_data
  where user_id = v_user_id
  for update;
  if v_revision is null then
    raise exception 'Savora data was not found' using errcode = 'P0002';
  end if;
  if v_revision <> p_expected_revision then
    raise exception 'Savora data changed; reload and retry the receipt undo' using errcode = '40001';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(coalesce(v_current_data -> 'receiptImports', '[]'::jsonb)) as item
    where item ->> 'fingerprint' = p_fingerprint
      and coalesce(item ->> 'undoneAt', '') <> ''
  ) then
    return jsonb_build_object('status', 'already_undone', 'revision', v_revision);
  end if;

  update public.savora_user_data
  set data = p_data, revision = v_revision + 1
  where user_id = v_user_id and revision = v_revision
  returning revision into v_revision;
  if v_revision is null then
    raise exception 'Savora data changed; reload and retry the receipt undo' using errcode = '40001';
  end if;

  return jsonb_build_object('status', 'undone', 'revision', v_revision);
end;
$$;

revoke all on function public.savora_undo_receipt(text, bigint, jsonb) from public, anon;
grant execute on function public.savora_undo_receipt(text, bigint, jsonb) to authenticated;

commit;
