create function public.delete_shared_glossary_passage(target_passage jsonb, expected_links uuid[])
returns boolean language plpgsql set search_path = '' as $$
declare
  passage_id_to_delete uuid := (target_passage->>'id')::uuid;
  current_passage jsonb;
  current_links uuid[];
begin
  select to_jsonb(p) into current_passage
    from public.glossary_passages p where id = passage_id_to_delete for update;
  if current_passage is null or current_passage is distinct from target_passage then return false; end if;

  -- The passage lock prevents new foreign-key references while the link rows
  -- are locked, checked against the warning, and deleted.
  select coalesce(array_agg(entry_id order by entry_id), '{}'::uuid[]) into current_links
    from (select entry_id from public.glossary_entry_passages
          where passage_id = passage_id_to_delete for update) links;
  if cardinality(current_links) = 0 or current_links is distinct from
      array(select entry_id from unnest(expected_links) as expected(entry_id) order by entry_id)
    then return false;
  end if;

  delete from public.glossary_entry_passages where passage_id = passage_id_to_delete;
  delete from public.glossary_passages where id = passage_id_to_delete;
  return true;
end;
$$;

revoke execute on function public.delete_shared_glossary_passage(jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.delete_shared_glossary_passage(jsonb, uuid[]) to service_role;
