import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const [archive, dist] = process.argv.slice(2);
if (!archive || !dist) throw new Error("Usage: node scripts/restore-glossary-local.mjs BACKUP.json.gz PGLITE_DIST");
const data = JSON.parse(gunzipSync(await readFile(archive)));
const tables = [
  ["entries", "glossary_entries"],
  ["passages", "glossary_passages"],
  ["bibliography", "glossary_bibliography"],
  ["entryPassages", "glossary_entry_passages"],
  ["entryReferences", "glossary_entry_references"]
];
assert(data.version === 1 || data.version === 2, "Unsupported archive version");
assert(Array.isArray(data.entries) && data.entries.length > 0, "Missing entries");
if (data.version === 1) for (const [field] of tables.slice(1)) data[field] = [];
for (const [field] of tables) assert(Array.isArray(data[field]), "Missing archive field: " + field);

const { PGlite } = await import(pathToFileURL(resolve(dist, "index.js")));
const { pg_trgm } = await import(pathToFileURL(resolve(dist, "contrib/pg_trgm.js")));
const directory = await mkdtemp(join(tmpdir(), "glossary-backup-restore-"));
const db = new PGlite(join(directory, "database"), { extensions: { pg_trgm } });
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
    // Auth users are not part of this archive; the local UUIDs preserve foreign keys.
    await tx.query(`
      insert into auth.users
      select distinct editor::uuid from jsonb_array_elements($1::jsonb) row,
      lateral (values (row->>'created_by'), (row->>'updated_by')) editors(editor)
      where editor is not null`, [JSON.stringify(data.entries)]);
    for (const [field, table] of tables) {
      await tx.query(`insert into public.${table} select * from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
        [JSON.stringify(data[field])]);
    }
    const { rows: [{ snapshot }] } = await tx.query("select public.glossary_backup_snapshot() as snapshot");
    for (const [field] of tables) assert.equal(snapshot[field].length, data[field].length, field + " count differs");
    if (data.version === 2) {
      for (const [field] of tables) assert.deepEqual(snapshot[field], data[field], field + " differs after restore");
    }
  });
  console.log(JSON.stringify({ directory, version: data.version,
    counts: Object.fromEntries(tables.map(([field]) => [field, data[field].length])) }));
} finally {
  await db.close();
}
