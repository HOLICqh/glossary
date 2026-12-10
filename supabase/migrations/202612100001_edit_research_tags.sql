create function public.edit_glossary_research_tags(record_kind text, changes jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  change record;
begin
  if record_kind not in ('passages', 'bibliography') then
    raise exception 'Unknown research record kind';
  end if;
  for change in select * from jsonb_to_recordset(changes) as c(id uuid, original jsonb, replacement jsonb)
    order by c.id
  loop
    if record_kind = 'passages' then
      update public.glossary_passages p set
        quotation_html = change.replacement->>'quotation_html',
        translation_html = change.replacement->>'translation_html',
        citation_html = change.replacement->>'citation_html'
      where p.id = change.id and to_jsonb(p) = change.original;
    else
      update public.glossary_bibliography b set reference_html = change.replacement->>'reference_html'
      where b.id = change.id and to_jsonb(b) = change.original;
    end if;
    if not found then
      raise exception 'A selected record changed. Refresh and try again.' using errcode = '40001';
    end if;
  end loop;
end;
$$;

revoke execute on function public.edit_glossary_research_tags(text, jsonb) from public, anon, authenticated;
grant execute on function public.edit_glossary_research_tags(text, jsonb) to service_role;
