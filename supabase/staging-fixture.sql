-- Run only in a dedicated staging project after the schema migrations.
-- The application serves public reads; no direct data access is needed.
revoke all on public.glossary_entries, public.glossary_passages,
  public.glossary_bibliography, public.glossary_entry_passages,
  public.glossary_entry_references from anon, authenticated;
grant select, insert, update, delete on public.glossary_entries,
  public.glossary_passages, public.glossary_bibliography, public.glossary_entry_passages,
  public.glossary_entry_references to service_role;

insert into public.glossary_entries
  (id, headword_pinyin, headword_characters, heading_rich_text, sort_key,
   english_gloss_or_translation, entry_type, status, body_rich_text, plain_text_search_cache)
values
  ('a0000000-0000-4000-8000-000000000001', 'gou', U&'\72D7', 'gou ' || U&'\72D7', 'gou',
   '', 'concept', 'draft', '<p>Synthetic staging entry. See Example (2001: 10).</p><p>%% Staging editorial note.</p>',
   'gou dog synthetic staging'),
  ('a0000000-0000-4000-8000-000000000002', 'quan', U&'\72AC', 'quan ' || U&'\72AC', 'quan',
   '', 'concept', 'draft', '<p>Second synthetic entry with a shared passage.</p>', 'quan dog synthetic staging');

insert into public.glossary_passages (id, quotation_html, translation_html, citation_html)
values ('a0000000-0000-4000-8000-000000000003', '<p>' || U&'\72D7\3002' || '</p>',
  '<p>A <em>dog</em>.</p>', '<p>Example (2001: 10).</p>');

insert into public.glossary_bibliography (id, citation_key, reference_html)
values ('a0000000-0000-4000-8000-000000000004', 'Example (2001)',
  '<p>Example, Alex. <em>Staging Reference</em>. 2001.</p>');

insert into public.glossary_entry_passages (entry_id, ordinal, passage_id) values
  ('a0000000-0000-4000-8000-000000000001', 1, 'a0000000-0000-4000-8000-000000000003'),
  ('a0000000-0000-4000-8000-000000000002', 1, 'a0000000-0000-4000-8000-000000000003');

insert into public.glossary_entry_references (entry_id, reference_id)
values ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004');
