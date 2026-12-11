import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bibliographyImportChanges, planBibliographyImport } from "../lib/bibliography-import.mjs";

const [dist] = process.argv.slice(2);
if (!dist) throw new Error("Usage: node scripts/test-research-pilot.mjs PGLITE_DIST");
const { PGlite } = await import(pathToFileURL(resolve(dist, "index.js")));
const { pg_trgm } = await import(pathToFileURL(resolve(dist, "contrib/pg_trgm.js")));
const directory = await mkdtemp(join(tmpdir(), "glossary-cutover-rehearsal-"));
const database = join(directory, "database");
const first = randomUUID();
const second = randomUUID();
const body = "<p>See [1], [2, 3], and [4].</p>";
let server;
try {
  const db = new PGlite(database, { extensions: { pg_trgm } });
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
    const entry = randomUUID();
    await db.query(`insert into public.glossary_entries
      (id, headword_pinyin, heading_rich_text, sort_key, english_gloss_or_translation, entry_type, status, body_rich_text)
      values ($1, 'SQL fixture', 'SQL fixture', 'fixture', '', 'text', 'draft', $2)`, [entry, body]);
    await db.exec("grant usage on schema public to anon, authenticated, service_role");
    const functions = [
      "attach_glossary_attestation(uuid,uuid,integer)", "create_glossary_attestation(uuid,text,text,text,integer)",
      "detach_glossary_attestation(uuid,uuid,integer)", "renumber_glossary_attestations(uuid,jsonb)",
      "delete_shared_glossary_passage(jsonb,uuid[])", "apply_glossary_bibliography_import(jsonb,jsonb)"
    ];
    for (const name of functions) {
      const { rows: [permissions] } = await db.query(`select
        has_function_privilege('anon', $1, 'execute') as anon,
        has_function_privilege('authenticated', $1, 'execute') as authenticated,
        has_function_privilege('service_role', $1, 'execute') as service`, ["public." + name]);
      assert.deepEqual(permissions, { anon: false, authenticated: false, service: true });
    }
    const createSql = (ordinal) => db.query(
      "select public.create_glossary_attestation($1, 'SQL passage', '', '', $2)", [entry, ordinal]);
    const readSql = async () => (await db.query(
      "select passage_id as id, ordinal from public.glossary_entry_passages where entry_id = $1 order by ordinal", [entry])).rows;
    const renumberSql = async (expected) => (await db.query(
      "select public.renumber_glossary_attestations($1, $2::jsonb) as ok", [entry, JSON.stringify(expected)])).rows[0].ok;
    const detachSql = (link) => db.query(
      "select public.detach_glossary_attestation($1, $2, $3)", [entry, link.id, link.ordinal]);
    await createSql(null);
    await db.query("select public.create_glossary_attestation($1, 'Legacy append', '', '')", [entry]);
    await createSql(null);
    const original = await readSql();
    await detachSql(original[1]);
    assert.equal(await renumberSql(original), false);
    await db.query("select public.attach_glossary_attestation($1, $2, 2)", [entry, original[1].id]);
    assert.deepEqual(await readSql(), original);
    await detachSql(original[1]);
    await createSql(2);
    const { rows: [{ count }] } = await db.query("select count(*)::int from public.glossary_passages");
    await assert.rejects(createSql(2), { code: "23505" });
    await assert.rejects(createSql(4), { code: "23505" });
    assert.equal((await db.query("select count(*)::int from public.glossary_passages")).rows[0].count, count);
    await detachSql(original[0]);
    const gaps = await readSql();
    assert.equal(await renumberSql(gaps), true);
    assert.deepEqual(await readSql(), gaps.map(({ id }, index) => ({ id, ordinal: index + 1 })));
    const { rows: [target] } = await db.query("select * from public.glossary_passages where id = $1", [gaps[0].id]);
    const other = randomUUID();
    await db.query(`insert into public.glossary_entries
      (id, headword_pinyin, heading_rich_text, sort_key, english_gloss_or_translation, entry_type, status, body_rich_text)
      values ($1, 'Another SQL fixture', 'Another SQL fixture', 'fixture', '', 'text', 'draft', $2)`, [other, body]);
    await db.query("select public.attach_glossary_attestation($1, $2)", [other, target.id]);
    const deleteSql = async (passage, links) => (await db.query(
      "select public.delete_shared_glossary_passage($1::jsonb, $2::uuid[]) as ok", [JSON.stringify(passage), links])).rows[0].ok;
    assert.equal(await deleteSql(target, [entry]), false);
    assert.equal(await deleteSql({ ...target, quotation_html: "Stale text" }, [entry, other]), false);
    assert.equal(await deleteSql(target, [other, entry]), true);
    const { rows: [remaining] } = await db.query(`select
      exists (select from public.glossary_passages where id = $1) as passage,
      exists (select from public.glossary_entry_passages where passage_id = $1) as links`, [target.id]);
    assert.deepEqual(remaining, { passage: false, links: false });
    assert.equal((await db.query("select body_rich_text from public.glossary_entries where id = $1", [other])).rows[0].body_rich_text, body);
    assert.equal((await db.query("select body_rich_text from public.glossary_entries where id = $1", [entry])).rows[0].body_rich_text, body);
    const { rows: [oldEdition] } = await db.query(`insert into public.glossary_bibliography (citation_key, reference_html)
      values ('SQL Author (2000)', '<p><em>Original edition</em> #chapter</p>') returning id, citation_key, reference_html`);
    await db.query("insert into public.glossary_entry_references (entry_id, reference_id) values ($1, $2)", [entry, oldEdition.id]);
    const sqlSource = "@SQL Author (2000)\n*New edition*.";
    const [sqlClash] = planBibliographyImport(sqlSource, [oldEdition], {}, {});
    const sqlPlan = planBibliographyImport(sqlSource, [oldEdition], {}, { editions: { 1: sqlClash.clash.fingerprint } });
    const { changes } = bibliographyImportChanges(sqlPlan, [oldEdition], "#import2612111200");
    const applySql = async (snapshot) => (await db.query("select public.apply_glossary_bibliography_import($1::jsonb, $2::jsonb) as result",
      [JSON.stringify(snapshot), JSON.stringify(changes)])).rows[0].result;
    assert.equal(await applySql([]), null);
    assert.deepEqual(await applySql([oldEdition]), { created: 1, updated: 1 });
    assert.equal(await applySql([oldEdition]), null);
    const { rows: sqlEditions } = await db.query("select id, citation_key, reference_html from public.glossary_bibliography order by citation_key");
    assert.equal(sqlEditions.length, 2);
    assert.equal(sqlEditions[0].id, oldEdition.id);
    assert.equal(sqlEditions[1].citation_key, "SQL Author (2000)%");
    assert.ok(sqlEditions[0].reference_html.startsWith(oldEdition.reference_html));
    assert.ok(sqlEditions[1].reference_html.includes("<em>New edition</em>"));
    assert.ok(sqlEditions.every(({ reference_html }) => reference_html.includes("#bib-review") && reference_html.includes("#import2612111200")));
    assert.equal((await db.query("select reference_id from public.glossary_entry_references where entry_id = $1", [entry])).rows[0].reference_id, oldEdition.id);
    await db.query("delete from public.glossary_entry_references where entry_id = $1 and reference_id = $2", [entry, oldEdition.id]);
    await db.query("delete from public.glossary_bibliography where id = any($1::uuid[])", [sqlEditions.map(({ id }) => id)]);
    console.log("Bibliography import SQL passed: suffix keys, formatting, review tags, preserved links, and stale snapshot rejection.");
    console.log("Supabase migration SQL passed: permissions, numbering, stale snapshots and atomic shared passage deletion.");
  } finally {
    await db.close();
  }
  server = spawn(process.execPath, [
    fileURLToPath(new URL("./serve-research-pilot.mjs", import.meta.url)), database, resolve(dist)
  ], { env: { ...process.env, GLOSSARY_RESEARCH_PILOT_PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  const port = await new Promise((done, fail) => {
    let output = "";
    server.stdout.on("data", (chunk) => {
      output += chunk;
      const match = /ready on 127\.0\.0\.1:(\d+)/.exec(output);
      if (match) done(match[1]);
    });
    server.once("error", fail);
    server.once("exit", (code) => fail(new Error(`Pilot exited before readiness: ${code}`)));
  });
  async function request(path, payload, status = 200, method = payload ? "POST" : "GET") {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: payload && JSON.stringify(payload)
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
    return data;
  }

  const read = (id = first) => request(`/entry?id=${id}&allowEmpty=1`);
  const attach = (passageId, ordinal, status = 200, entryId = first) => request("/attach", { entryId, passageId, ordinal }, status);
  const create = (name, ordinal, status = 200) => request("/passage", {
    entryId: first, quotation_html: name, translation_html: "Translation", citation_html: "Locator", ordinal
  }, status);
  const detach = ({ id, ordinal }) => request("/detach", { entryId: first, passageId: id, ordinal });
  const positions = async () => (await read()).passages.map(({ ordinal }) => ordinal);
  const assertPositions = async (expected) => assert.deepEqual(await positions(), expected);

  assert.deepEqual(await read(), { passages: [], manualReferences: [] });
  for (const id of [first, second]) {
    await request("/register-entry", { id, headword_pinyin: "Fixture", headword_characters: "", sort_key: "fixture",
      heading_rich_text: "Fixture", body_rich_text: body });
  }
  for (const name of ["First", "Second", "Third"]) await create(name);
  const [a, b, c] = (await read()).passages;
  await attach(b.id, undefined, 200, second);
  await detach(b);
  await assertPositions([1, 3]);
  assert.equal((await read(second)).passages[0].id, b.id);
  await attach(b.id, 2);
  await assertPositions([1, 2, 3]);
  await detach(b);
  await create("Replacement", 2);
  await create("Append");
  await assertPositions([1, 2, 3, 4]);
  const catalogueCount = (await request("/passages")).length;
  await create("Must roll back", 2, 409);
  await attach(b.id, 2, 409);
  assert.equal((await request("/passages")).length, catalogueCount);
  const oldList = (await read()).passages.map(({ id, ordinal }) => ({ id, ordinal }));
  await detach(a);
  await request("/renumber-passages", { entryId: first, expected: oldList }, 409);
  await assertPositions([2, 3, 4]);
  const expected = (await read()).passages.map(({ id, ordinal }) => ({ id, ordinal }));
  await request("/renumber-passages", { entryId: first, expected });
  await assertPositions([1, 2, 3]);
  assert.equal((await read()).passages[1].id, c.id);
  assert.equal((await read()).body_rich_text, body);

  await attach(b.id);
  await request("/passage", { ...b, quotation_html: "Edited shared passage" }, 200, "PATCH");
  for (const id of [first, second]) {
    assert.equal((await read(id)).passages.find((item) => item.id === b.id).quotation_html, "Edited shared passage");
  }
  const reference = await request("/bibliography", { id: "", citation_key: "Author (2000)", reference_html: "Shared book." });
  for (const entryId of [first, second]) await request("/reference-link", { entryId, referenceId: reference.id });
  assert.deepEqual((await read()).manualReferences, [reference.id]);
  await request("/reference-unlink", { entryId: first, referenceId: reference.id });
  assert.deepEqual((await read()).manualReferences, []);
  assert.deepEqual((await read(second)).manualReferences, [reference.id]);
  assert.ok((await request("/bibliography")).some(({ id }) => id === reference.id));
  const source = "Alpha, Ada. *First import*. 2001.\n\nBeta, Bea. *Second import*. 2002.";
  const preview = await request("/bibliography-import", { source });
  assert.deepEqual(preview.plan.map(({ status }) => status), ["new", "new"]);
  assert.equal((await request("/bibliography-import", { source, token: preview.token })).created, 2);
  const imported = (await request("/bibliography")).filter(({ reference_html }) => /First import|Second import/.test(reference_html));
  const tags = imported.map(({ reference_html }) => reference_html.match(/<p>(#import\d{10})<\/p>$/)?.[1]);
  assert.equal(tags.length, 2);
  assert.match(tags[0], /^#import\d{10}$/);
  assert.equal(tags[0], tags[1]);
  const repeated = await request("/bibliography-import", { source });
  assert.deepEqual(repeated.plan.map(({ status }) => status), ["unchanged", "unchanged"]);
  const overlapSource = "@Author (2000)\nShared book.\n\n" + source;
  const overlapDecisions = { skip: [2, 3] };
  const overlap = await request("/bibliography-import", { source: overlapSource, decisions: overlapDecisions });
  assert.deepEqual(overlap.plan.map(({ status }) => status), ["unchanged", "skipped", "skipped"]);
  const batch = await request("/bibliography-import", { source: overlapSource, decisions: overlapDecisions, token: overlap.token });
  assert.deepEqual([batch.created, batch.updated, batch.tagged], [0, 0, 1]);
  const afterOverlap = await request("/bibliography");
  assert.equal(afterOverlap.find(({ id }) => id === reference.id).reference_html, reference.reference_html + "<p>" + batch.tag + "</p>");
  assert.deepEqual(afterOverlap.filter(({ id }) => imported.some((item) => item.id === id)), imported);
  const revisedSource = "@Author (2000)\n*Corrected shared book.*\n\nMissing key.";
  const clash = await request("/bibliography-import", { source: revisedSource });
  assert.deepEqual(clash.plan.map(({ status }) => status), ["review", "review"]);
  await request("/bibliography-import", { source: revisedSource, token: clash.token }, 409);
  const decisions = { updates: { 1: clash.plan[0].clash.fingerprint }, skip: [2] };
  const resolved = await request("/bibliography-import", { source: revisedSource, decisions });
  assert.deepEqual(resolved.plan.map(({ status }) => status), ["update", "skipped"]);
  assert.equal((await request("/bibliography-import", { source: revisedSource, decisions, token: resolved.token })).updated, 1);
  const updatedReference = (await request("/bibliography")).find(({ id }) => id === reference.id);
  assert.match(updatedReference.reference_html, /<em>Corrected shared book\.<\/em>/);
  assert.deepEqual((await read(second)).manualReferences, [reference.id]);
  const editionSource = "@Author (2000)\n*Another edition.*";
  const editionClash = await request("/bibliography-import", { source: editionSource });
  const editionDecisions = { editions: { 1: editionClash.plan[0].clash.fingerprint } };
  const blockedEdition = await request("/bibliography-import", { source: editionSource, decisions: editionDecisions,
    keyOverrides: { 1: "Author (2000)" } });
  assert.equal(blockedEdition.plan[0].status, "review");
  const editionRequest = { source: editionSource, decisions: editionDecisions };
  const editionPreview = await request("/bibliography-import", editionRequest);
  assert.equal(editionPreview.plan[0].editionOf, reference.id);
  const editionBatch = await request("/bibliography-import", { ...editionRequest, token: editionPreview.token });
  assert.deepEqual([editionBatch.created, editionBatch.updated, editionBatch.tagged], [1, 0, 1]);
  assert.equal(editionBatch.markedForReview, 2);
  const editions = await request("/bibliography");
  const oldEdition = editions.find(({ id }) => id === reference.id);
  const newEdition = editions.find(({ citation_key }) => citation_key === "Author (2000)%");
  assert.equal(oldEdition.citation_key, "Author (2000)");
  const batchStamp = "<p>" + editionBatch.tag + "</p>";
  const oldText = oldEdition.reference_html.replace("<p>#bib-review</p>", "");
  assert.equal(updatedReference.reference_html.includes(batchStamp) ? oldText : oldText.replace(batchStamp, ""),
    updatedReference.reference_html);
  assert.match(newEdition.reference_html, /<em>Another edition\.<\/em>/);
  for (const item of [oldEdition, newEdition]) {
    assert.ok(item.reference_html.includes("#bib-review"));
    assert.ok(item.reference_html.includes(editionBatch.tag));
  }
  assert.deepEqual((await read(second)).manualReferences, [reference.id]);
  const shared = (await read()).passages.find(({ id }) => id === b.id);
  const deleteShared = (passage, expectedLinks, status = 200) =>
    request("/shared-passage-delete", { passage, expectedLinks }, status);
  await deleteShared(shared, [first], 409);
  await deleteShared(b, [first, second], 409);
  assert.ok((await read()).passages.some(({ id }) => id === b.id));
  assert.ok((await read(second)).passages.some(({ id }) => id === b.id));
  await deleteShared(shared, [second, first]);
  assert.ok(!(await request("/passages")).some(({ id }) => id === b.id));
  await assertPositions([1, 2, 3]);
  assert.equal((await read(second)).passages.length, 0);
  for (const id of [first, second]) assert.equal((await read(id)).body_rich_text, body);
  console.log("Shared passage deletion passed: stale record/links rejected, all links removed, body text preserved.");
  console.log("Disposable research pilot passed: new entries, attach/detach, slot reuse and append, atomic conflicts, renumbering, unchanged body, shared edits, and bibliography unlink.");
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  await rm(directory, { recursive: true, force: true });
}
