-- Retain the complete v9 source before upgrading a career to v10.
begin;

alter table public.save_slots add column if not exists loan_report_save_previous jsonb;

create or replace function public.preserve_fieldwork_save_revision()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare
  prior_version integer;
  incoming_version integer;
  previous_row jsonb;
begin
  if tg_op = 'INSERT' then
    new.fieldwork_previous := null;
    new.large_save_previous := null;
    new.archive_save_previous := null;
    new.world_history_save_previous := null;
    new.loan_report_save_previous := null;
    return new;
  end if;

  prior_version := (old.state->>'schemaVersion')::integer;
  incoming_version := (new.state->>'schemaVersion')::integer;
  if prior_version >= 6 and coalesce(incoming_version, 0) < prior_version then
    raise exception 'This slot requires a newer version of Talent Scout.' using errcode = '22000';
  end if;
  if prior_version >= 7 and (
    new.saved_at < old.saved_at or (
      new.saved_at = old.saved_at and
      row(new.state, new.name, new.scout_name, new.season, new.week, new.specialization, new.reputation)
        is distinct from row(old.state, old.name, old.scout_name, old.season, old.week, old.specialization, old.reputation)
    )
  ) then
    raise exception 'A different cloud career revision is already saved in this slot.' using errcode = '40001';
  end if;
  new.fieldwork_previous := old.fieldwork_previous;
  new.large_save_previous := old.large_save_previous;
  new.archive_save_previous := old.archive_save_previous;
  new.world_history_save_previous := old.world_history_save_previous;
  new.loan_report_save_previous := old.loan_report_save_previous;
  if prior_version in (5, 6, 7, 8, 9) and incoming_version > prior_version then
    if new.saved_at < old.saved_at then
      raise exception 'A newer career is already saved in this slot.' using errcode = '40001';
    end if;
    previous_row := to_jsonb(old) - 'fieldwork_previous' - 'large_save_previous'
      - 'archive_save_previous' - 'world_history_save_previous' - 'loan_report_save_previous';
    if prior_version = 5 then new.fieldwork_previous := previous_row; end if;
    if prior_version = 6 then new.large_save_previous := previous_row; end if;
    if prior_version = 7 then new.archive_save_previous := previous_row; end if;
    if prior_version = 8 then new.world_history_save_previous := previous_row; end if;
    if prior_version = 9 then new.loan_report_save_previous := previous_row; end if;
  end if;
  return new;
end
$$;

create or replace function public.delete_checked_career(expected_owner uuid, requested_slot integer, deleted_at bigint, supported_schema integer)
returns void language plpgsql security invoker set search_path = pg_catalog as $$
declare
  owner_id uuid := auth.uid();
  previous_timestamp bigint;
  previous_version integer;
begin
  if owner_id is null or owner_id is distinct from expected_owner or requested_slot is null or requested_slot not between 0 and 5
      or deleted_at is null or deleted_at < 0 or supported_schema is null or supported_schema not in (7, 8, 9, 10) then
    raise exception 'Invalid save deletion request.' using errcode = '22023';
  end if;
  select saved_at, (state->>'schemaVersion')::integer into previous_timestamp, previous_version
    from public.save_slots where user_id = owner_id and slot = requested_slot for update;
  if not found then return; end if;
  if previous_version > supported_schema or previous_timestamp > deleted_at then
    raise exception 'This cloud career changed before the queued deletion.' using errcode = '40001';
  end if;
  perform set_config('talentscout.checked_save_delete', owner_id::text || ':' || requested_slot::text || ':' || previous_timestamp::text, true);
  delete from public.save_slots where user_id = owner_id and slot = requested_slot;
  perform set_config('talentscout.checked_save_delete', '', true);
end
$$;

commit;
