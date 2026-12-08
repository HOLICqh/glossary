create table public.glossary_passages (
  id uuid primary key default gen_random_uuid(),
  quotation_html text not null,
  translation_html text not null default '',
  citation_html text not null default ''
);

create table public.glossary_entry_passages (
  entry_id uuid not null references public.glossary_entries(id) on delete cascade,
  ordinal integer not null check (ordinal > 0),
  passage_id uuid not null references public.glossary_passages(id),
  primary key (entry_id, ordinal)
);

create index glossary_entry_passages_passage_idx
  on public.glossary_entry_passages(passage_id);

create table public.glossary_bibliography (
  id uuid primary key default gen_random_uuid(),
  citation_key text not null default '',
  reference_html text not null
);

create table public.glossary_entry_references (
  entry_id uuid not null references public.glossary_entries(id) on delete cascade,
  reference_id uuid not null references public.glossary_bibliography(id),
  primary key (entry_id, reference_id)
);

alter table public.glossary_passages enable row level security;
alter table public.glossary_entry_passages enable row level security;
alter table public.glossary_bibliography enable row level security;
alter table public.glossary_entry_references enable row level security;

create function public.attach_glossary_attestation(target_entry uuid, target_passage uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.glossary_entries where id = target_entry for update;
  if not exists (
    select 1 from public.glossary_entry_passages where entry_id = target_entry and passage_id = target_passage
  ) then
    insert into public.glossary_entry_passages (entry_id, ordinal, passage_id)
    select target_entry, coalesce(max(ordinal), 0) + 1, target_passage
    from public.glossary_entry_passages where entry_id = target_entry;
  end if;
end;
$$;

create function public.create_glossary_attestation(
  target_entry uuid, quotation_html text, translation_html text, citation_html text
)
returns void language plpgsql set search_path = '' as $$
declare new_passage uuid;
begin
  insert into public.glossary_passages (quotation_html, translation_html, citation_html)
  values (quotation_html, translation_html, citation_html) returning id into new_passage;
  perform public.attach_glossary_attestation(target_entry, new_passage);
end;
$$;

revoke execute on function public.attach_glossary_attestation(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.create_glossary_attestation(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.attach_glossary_attestation(uuid, uuid) to service_role;
grant execute on function public.create_glossary_attestation(uuid, text, text, text) to service_role;
