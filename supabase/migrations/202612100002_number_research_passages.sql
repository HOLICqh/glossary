-- Lock the same entry row for every attachment change, including legacy appends.
create function public.attach_glossary_attestation(target_entry uuid, target_passage uuid, target_ordinal integer)
returns void language plpgsql set search_path = '' as $$
declare last_ordinal integer;
begin
  perform 1 from public.glossary_entries where id = target_entry for update;
  if exists (
    select 1 from public.glossary_entry_passages where entry_id = target_entry and passage_id = target_passage
  ) then return; end if;
  select coalesce(max(ordinal), 0) into last_ordinal
    from public.glossary_entry_passages where entry_id = target_entry;
  if target_ordinal is not null and (target_ordinal < 1 or target_ordinal >= last_ordinal or exists (
    select 1 from public.glossary_entry_passages where entry_id = target_entry and ordinal = target_ordinal
  )) then
    raise exception 'Passage number no longer available' using errcode = '23505';
  end if;
  insert into public.glossary_entry_passages (entry_id, ordinal, passage_id)
    values (target_entry, coalesce(target_ordinal, last_ordinal + 1), target_passage);
end;
$$;

create function public.create_glossary_attestation(
  target_entry uuid, quotation_html text, translation_html text, citation_html text, target_ordinal integer
)
returns void language plpgsql set search_path = '' as $$
declare new_passage uuid;
begin
  insert into public.glossary_passages (quotation_html, translation_html, citation_html)
    values (quotation_html, translation_html, citation_html) returning id into new_passage;
  perform public.attach_glossary_attestation(target_entry, new_passage, target_ordinal);
end;
$$;

create function public.detach_glossary_attestation(target_entry uuid, target_passage uuid, target_ordinal integer)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.glossary_entries where id = target_entry for update;
  delete from public.glossary_entry_passages
    where entry_id = target_entry and passage_id = target_passage and ordinal = target_ordinal;
end;
$$;

create function public.renumber_glossary_attestations(target_entry uuid, expected jsonb)
returns boolean language plpgsql set search_path = '' as $$
declare actual jsonb;
declare link record;
begin
  perform 1 from public.glossary_entries where id = target_entry for update;
  select coalesce(jsonb_agg(jsonb_build_object('id', passage_id, 'ordinal', ordinal) order by ordinal), '[]'::jsonb)
    into actual from public.glossary_entry_passages where entry_id = target_entry;
  if actual is distinct from expected then return false; end if;
  -- In ascending order, each new ordinal is either unchanged or already vacant.
  for link in
    select ordinal, row_number() over (order by ordinal)::integer as new_ordinal
      from public.glossary_entry_passages where entry_id = target_entry order by ordinal
  loop
    if link.ordinal <> link.new_ordinal then
      update public.glossary_entry_passages set ordinal = link.new_ordinal
        where entry_id = target_entry and ordinal = link.ordinal;
    end if;
  end loop;
  return true;
end;
$$;

revoke execute on function public.attach_glossary_attestation(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public.create_glossary_attestation(uuid, text, text, text, integer) from public, anon, authenticated;
revoke execute on function public.detach_glossary_attestation(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public.renumber_glossary_attestations(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.attach_glossary_attestation(uuid, uuid, integer) to service_role;
grant execute on function public.create_glossary_attestation(uuid, text, text, text, integer) to service_role;
grant execute on function public.detach_glossary_attestation(uuid, uuid, integer) to service_role;
grant execute on function public.renumber_glossary_attestations(uuid, jsonb) to service_role;
