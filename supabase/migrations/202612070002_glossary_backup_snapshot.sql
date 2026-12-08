create function public.glossary_backup_snapshot()
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(e order by e.id) from public.glossary_entries e), '[]'::jsonb),
    'passages', coalesce((select jsonb_agg(p order by p.id) from public.glossary_passages p), '[]'::jsonb),
    'bibliography', coalesce((select jsonb_agg(b order by b.id) from public.glossary_bibliography b), '[]'::jsonb),
    'entryPassages', coalesce((select jsonb_agg(ep order by ep.entry_id, ep.ordinal) from public.glossary_entry_passages ep), '[]'::jsonb),
    'entryReferences', coalesce((select jsonb_agg(er order by er.entry_id, er.reference_id) from public.glossary_entry_references er), '[]'::jsonb)
  );
$$;

revoke execute on function public.glossary_backup_snapshot() from public, anon, authenticated;
grant execute on function public.glossary_backup_snapshot() to service_role;
