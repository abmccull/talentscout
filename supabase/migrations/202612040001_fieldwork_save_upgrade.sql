-- Uses the existing user-scoped save_slots row and its existing row-level security.
-- Keep the original v5 snapshot inside the same row and transaction as the first v6 write.
begin;

alter table public.save_slots add column if not exists fieldwork_previous jsonb;

create or replace function public.preserve_fieldwork_save_revision()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare
  prior_version integer;
  incoming_version integer;
begin
  if tg_op = 'INSERT' then
    new.fieldwork_previous := null;
    return new;
  end if;

  prior_version := (old.state->>'schemaVersion')::integer;
  incoming_version := (new.state->>'schemaVersion')::integer;
  if prior_version >= 6 and coalesce(incoming_version, 0) < prior_version then
    raise exception 'This slot requires a newer version of Talent Scout.' using errcode = '22000';
  end if;
  new.fieldwork_previous := old.fieldwork_previous;
  if prior_version = 5 and incoming_version = 6 then
    if new.saved_at < old.saved_at then
      raise exception 'A newer pre-fieldwork career is already saved in this slot.' using errcode = '40001';
    end if;
    new.fieldwork_previous := to_jsonb(old) - 'fieldwork_previous';
  end if;
  return new;
end
$$;

create or replace trigger preserve_fieldwork_save_revision
before insert or update on public.save_slots
for each row execute function public.preserve_fieldwork_save_revision();

commit;
