import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { inspectAttestations, projectLegacyAttestations } from "../lib/attestation-migration.mjs";

const [archive, dist] = process.argv.slice(2);
if (!archive || !dist) throw new Error("Usage: node scripts/rehearse-attestation-migration.mjs BACKUP.json.gz PGLITE_DIST");
const { PGlite } = await import(pathToFileURL(resolve(dist, "index.js")));
const { pg_trgm } = await import(pathToFileURL(resolve(dist, "contrib/pg_trgm.js")));
const { entries } = JSON.parse(gunzipSync(await readFile(archive)));
assert(Array.isArray(entries) && entries.length > 0);
const audit = inspectAttestations(entries);
const candidates = new Map(audit.candidates.map((entry) => [entry.entryId, entry.passages]));
const directory = await mkdtemp(join(tmpdir(), "glossary-cutover-rehearsal-"));
const db = new PGlite(join(directory, "database"), { extensions: { pg_trgm } });
let migrated = 0;
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.jwt() returns jsonb language sql as $$ select null::jsonb $$;
  `);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(name, migrations), "utf8"));
  }
  await db.transaction(async (tx) => {
    await tx.query(`
      insert into auth.users
      select distinct editor::uuid from jsonb_array_elements($1::jsonb) row,
      lateral (values (row->>'created_by'), (row->>'updated_by')) editors(editor)
      where editor is not null`, [JSON.stringify(entries)]);
    await tx.query("insert into public.glossary_entries select * from jsonb_populate_recordset(null::public.glossary_entries, $1::jsonb)", [JSON.stringify(entries)]);
    for (const entry of entries) {
      const passages = candidates.get(entry.id);
      if (!passages) continue;
      const projection = projectLegacyAttestations(entry.body_rich_text, passages.length);
      assert(projection, "Could not reproduce the parsed section boundary");
      for (const [index, passage] of passages.entries()) {
        await tx.query("select public.create_glossary_attestation($1, $2, $3, $4)", [
          entry.id, passage.quotationHtml, passage.translationHtml, passage.citationHtml
        ]);
        migrated++;
      }
      const update = await tx.query("update public.glossary_entries set body_rich_text = $2 where id = $1 and body_rich_text = $3", [
        entry.id, projection.body, entry.body_rich_text
      ]);
      assert.equal(update.affectedRows, 1);
    }
    const { rows } = await tx.query("select * from public.glossary_entries order by id");
    assert.equal(rows.length, entries.length);
    const original = new Map(entries.map((entry) => [entry.id, entry.body_rich_text]));
    for (const row of rows) {
      const previous = original.get(row.id);
      assert.equal(row.body_rich_text, candidates.has(row.id)
        ? projectLegacyAttestations(previous, candidates.get(row.id).length).body : previous);
    }
    const { rows: stored } = await tx.query(`
      select ep.entry_id, ep.ordinal, p.quotation_html, p.translation_html, p.citation_html
      from public.glossary_entry_passages ep join public.glossary_passages p on p.id = ep.passage_id`);
    assert.equal(stored.length, migrated);
    for (const row of stored) {
      const expected = candidates.get(row.entry_id)[row.ordinal - 1];
      assert.equal(row.quotation_html, expected.quotationHtml);
      assert.equal(row.translation_html, expected.translationHtml);
      assert.equal(row.citation_html, expected.citationHtml);
    }
    await writeFile(join(directory, "glossary.json"), JSON.stringify(rows), { mode: 0o600 });
  });
  const report = { directory, entries: entries.length, migratedEntries: candidates.size, migratedPassages: migrated, review: audit.review };
  await writeFile(join(directory, "review.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await db.close();
}
