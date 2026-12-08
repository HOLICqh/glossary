create function public.apply_glossary_bibliography_import(expected_catalogue jsonb, changes jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  current_catalogue jsonb;
  item record;
  created integer := 0;
  updated integer := 0;
begin
  -- Serialize imports and single-record writes until the comparison and batch complete.
  lock table public.glossary_bibliography in share row exclusive mode;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'citation_key', b.citation_key, 'reference_html', b.reference_html
  ) order by b.id), '[]'::jsonb)
    into current_catalogue from public.glossary_bibliography b;
  if current_catalogue is distinct from expected_catalogue then
    return null;
  end if;

  for item in select * from jsonb_to_recordset(changes)
    as c(id uuid, citation_key text, reference_html text)
  loop
    if item.id is null then
      insert into public.glossary_bibliography (citation_key, reference_html)
      values (item.citation_key, item.reference_html);
      created := created + 1;
    else
      update public.glossary_bibliography set reference_html = item.reference_html
      where id = item.id and citation_key = item.citation_key;
      if not found then
        raise exception 'Bibliography update target is invalid';
      end if;
      updated := updated + 1;
    end if;
  end loop;
  return jsonb_build_object('created', created, 'updated', updated);
end;
$$;

revoke execute on function public.apply_glossary_bibliography_import(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.apply_glossary_bibliography_import(jsonb, jsonb) to service_role;
