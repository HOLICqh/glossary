import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { inspectAttestations, projectLegacyAttestations } from "../lib/attestation-migration.mjs";

const archive = process.argv[2];
if (!archive) throw new Error("Usage: node scripts/prepare-attestation-cutover.mjs BACKUP.json.gz");
const { entries, createdAt } = JSON.parse(gunzipSync(await readFile(archive)));
assert(Array.isArray(entries) && entries.length > 0);
const audit = inspectAttestations(entries);
const originals = new Map(entries.map((entry) => [entry.id, entry]));
const changes = audit.candidates.map(({ entryId, passages }) => {
  const original = originals.get(entryId);
  const projection = projectLegacyAttestations(original.body_rich_text, passages.length);
  assert(projection && original.updated_at, "Migration candidate does not match the source");
  return {
    id: entryId, expected_revision: original.updated_at,
    original_body: original.body_rich_text, migrated_body: projection.body,
    passages: passages.map((passage, index) => ({
      id: randomUUID(), ordinal: index + 1, quotation_html: passage.quotationHtml,
      translation_html: passage.translationHtml, citation_html: passage.citationHtml
    }))
  };
});
const directory = await mkdtemp(join(tmpdir(), "glossary-cutover-plan-"));
const json = JSON.stringify(changes);
let delimiter = "$glossary_rows$";
while (json.includes(delimiter)) delimiter = "$glossary_" + randomUUID().replaceAll("-", "") + "$";
const setup = `begin;
lock table public.glossary_entries, public.glossary_entry_passages, public.glossary_passages
  in share row exclusive mode;
create temporary table glossary_cutover on commit drop as
select * from jsonb_to_recordset(${delimiter}${json}${delimiter}::jsonb)
  as c(id uuid, expected_revision timestamptz, original_body text, migrated_body text, passages jsonb);
create temporary view glossary_cutover_passages as
select c.id as entry_id, p.*
from glossary_cutover c cross join lateral jsonb_to_recordset(c.passages)
  as p(id uuid, ordinal integer, quotation_html text, translation_html text, citation_html text);
`;
const forward = `${setup}
do $$ begin
  if exists (
    select 1 from glossary_cutover c left join public.glossary_entries e on e.id = c.id
    where e.updated_at is distinct from c.expected_revision or e.body_rich_text is distinct from c.original_body
      or exists (select 1 from public.glossary_entry_passages ep where ep.entry_id = c.id)
  ) then raise exception 'Glossary changed after backup; no attestations were migrated'; end if;
end $$;
insert into public.glossary_passages (id, quotation_html, translation_html, citation_html)
select id, quotation_html, translation_html, citation_html from glossary_cutover_passages;
insert into public.glossary_entry_passages (entry_id, ordinal, passage_id)
select entry_id, ordinal, id from glossary_cutover_passages;
-- Keep legacy passage terms searchable until the index can include shared records.
update public.glossary_entries e set body_rich_text = c.migrated_body from glossary_cutover c where e.id = c.id;
drop view glossary_cutover_passages;
commit;
`;
const rollback = `${setup}
do $$ begin
  if exists (
    select 1 from glossary_cutover c left join public.glossary_entries e on e.id = c.id
    where e.body_rich_text is distinct from c.migrated_body
  ) or exists (
    select entry_id, ordinal, passage_id from public.glossary_entry_passages ep
    where ep.entry_id in (select id from glossary_cutover)
       or ep.passage_id in (select id from glossary_cutover_passages)
    except select entry_id, ordinal, id from glossary_cutover_passages
  ) or exists (
    select entry_id, ordinal, id from glossary_cutover_passages
    except select entry_id, ordinal, passage_id from public.glossary_entry_passages
  ) or exists (
    select 1 from glossary_cutover_passages c left join public.glossary_passages p on p.id = c.id
    where row(p.quotation_html, p.translation_html, p.citation_html)
      is distinct from row(c.quotation_html, c.translation_html, c.citation_html)
  ) then raise exception 'Migrated content changed; reconcile before rolling back'; end if;
end $$;
update public.glossary_entries e set body_rich_text = c.original_body from glossary_cutover c where e.id = c.id;
delete from public.glossary_entry_passages ep using glossary_cutover_passages c where ep.passage_id = c.id;
delete from public.glossary_passages p using glossary_cutover_passages c where p.id = c.id;
drop view glossary_cutover_passages;
commit;
`;
const report = { directory, backupCreatedAt: createdAt, entries: entries.length, ready: changes.length,
  passages: changes.reduce((count, row) => count + row.passages.length, 0), review: audit.review };
for (const [name, contents] of [
  ["apply.sql", forward], ["rollback.sql", rollback], ["review.json", JSON.stringify(report, null, 2)]
]) await writeFile(join(directory, name), contents, { mode: 0o600 });
console.log(JSON.stringify({ directory, ready: report.ready, passages: report.passages, review: report.review.length }));
