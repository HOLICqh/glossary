import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { sep } from "node:path";
import { pathToFileURL } from "node:url";
import { bibliographyImportChanges, planBibliographyImport } from "../lib/bibliography-import.mjs";
import { importTimestampTag } from "../lib/import-timestamp.mjs";

const [database, runtime] = process.argv.slice(2);
if (!database || !runtime) throw new Error("Usage: node scripts/serve-research-pilot.mjs PILOT_DATABASE PGLITE_DIST");
const path = await realpath(database);
const temp = await realpath(tmpdir());
if (!path.startsWith(temp + sep) ||
    !/^glossary-(?:attestation-pilot|cutover-rehearsal)-[^/]+\/database$/.test(path.slice(temp.length + 1))) {
  throw new Error("Only the disposable local pilot database is supported.");
}
const { PGlite } = await import(pathToFileURL(runtime + "/index.js"));
const { pg_trgm } = await import(pathToFileURL(runtime + "/contrib/pg_trgm.js"));
const db = new PGlite(path, { extensions: { pg_trgm } });
const origins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);

function send(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}

async function readJson(request, limit = 1_000_000) {
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > limit) throw new Error("Request too large.");
  }
  return JSON.parse(text);
}

const server = createServer(async (request, response) => {
  const origin = request.headers.origin;
  if ((origin && !origins.has(origin)) || (!origin && request.method !== "GET")) {
    return send(response, 403, { error: "Only the local preview can modify the pilot." });
  }
  if (origin) response.setHeader("Access-Control-Allow-Origin", origin);
  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "Access-Control-Allow-Methods": "GET, POST, PATCH",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return response.end();
  }
  const url = new URL(request.url, "http://127.0.0.1:3147");
  try {
    if (request.method === "GET" && url.pathname === "/entries") {
      const { rows } = await db.query(`
        select e.id, headword_pinyin, headword_characters, count(ep.passage_id)::int as passage_count
        from glossary_entries e left join glossary_entry_passages ep on ep.entry_id = e.id
        group by e.id order by sort_key, e.id`);
      return send(response, 200, rows);
    }
    if (request.method === "GET" && url.pathname === "/entry") {
      const id = url.searchParams.get("id");
      const { rows: [entry] } = await db.query("select heading_rich_text, body_rich_text from glossary_entries where id = $1", [id]);
      if (!entry && url.searchParams.get("allowEmpty") !== "1") {
        return send(response, 404, { error: "Entry not found." });
      }
      const { rows: passages } = await db.query(`
        select p.*, ep.ordinal, (select count(*)::int from glossary_entry_passages where passage_id = p.id) as uses
        from glossary_entry_passages ep join glossary_passages p on p.id = ep.passage_id
        where ep.entry_id = $1 order by ep.ordinal`, [id]);
      const { rows: links } = await db.query("select reference_id from glossary_entry_references where entry_id = $1", [id]);
      return send(response, 200, { ...entry, passages, manualReferences: links.map(({ reference_id }) => reference_id) });
    }
    if (request.method === "POST" && url.pathname === "/register-entry") {
      const { id, headword_pinyin, headword_characters, sort_key, heading_rich_text, body_rich_text } = await readJson(request);
      await db.query(`
        insert into glossary_entries (
          id, headword_pinyin, headword_characters, sort_key, heading_rich_text, body_rich_text,
          english_gloss_or_translation, entry_type, status
        ) values ($1, $2, $3, $4, $5, $6, '', 'text', 'draft')
        on conflict (id) do nothing
      `, [id, headword_pinyin, headword_characters, sort_key, heading_rich_text, body_rich_text]);
      return send(response, 200, { ok: true });
    }
    if (request.method === "POST" && url.pathname === "/export-passages") {
      const { ids } = await readJson(request);
      if (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => typeof id !== "string")) {
        return send(response, 400, { error: "Invalid export entry IDs." });
      }
      const { rows } = await db.query(`
        select ep.entry_id, ep.ordinal, p.* from glossary_entry_passages ep
        join glossary_passages p on p.id = ep.passage_id
        where ep.entry_id = any($1::uuid[]) order by ep.entry_id, ep.ordinal`, [ids]);
      return send(response, 200, rows);
    }
    if (request.method === "POST" && url.pathname === "/passages") {
      const { quotation_html, translation_html, citation_html } = await readJson(request);
      await db.query("insert into glossary_passages (quotation_html, translation_html, citation_html) values ($1, $2, $3)",
        [quotation_html, translation_html, citation_html]);
      return send(response, 200, { ok: true });
    }
    if (request.method === "GET" && url.pathname === "/passages") {
      const { rows } = await db.query("select * from glossary_passages order by id");
      return send(response, 200, rows);
    }
    if (request.method === "GET" && url.pathname === "/library") {
      const { rows: [library] } = await db.query(`
        select
          coalesce((select jsonb_agg(p order by p.id) from glossary_passages p), '[]') as passages,
          coalesce((select jsonb_agg(b order by b.citation_key, b.id) from glossary_bibliography b), '[]') as bibliography,
          coalesce((select jsonb_agg(ep) from glossary_entry_passages ep), '[]') as "passageLinks",
          coalesce((select jsonb_agg(er) from glossary_entry_references er), '[]') as "referenceLinks"`);
      return send(response, 200, library);
    }
    if (request.method === "POST" && url.pathname === "/research-tags") {
      const { kind, changes } = await readJson(request, 32_000_000);
      try {
        await db.query("select public.edit_glossary_research_tags($1, $2::jsonb)", [kind, JSON.stringify(changes)]);
        return send(response, 200, { updated: changes.length });
      } catch (error) {
        if (error.code !== "40001") throw error;
        return send(response, 409, { error: "A selected record changed. Refresh and try again." });
      }
    }
    if (request.method === "POST" && url.pathname === "/shared-passage-delete") {
      const { passage, expectedLinks } = await readJson(request);
      const deleted = await db.transaction(async (tx) => {
        const { rows: [current] } = await tx.query(
          "select quotation_html, translation_html, citation_html from glossary_passages where id = $1 for update", [passage.id]);
        if (!current || Object.keys(current).some((field) => current[field] !== passage[field])) return false;
        const { rows } = await tx.query(
          "select entry_id from glossary_entry_passages where passage_id = $1 order by entry_id", [passage.id]);
        const expected = expectedLinks.slice().sort();
        if (rows.length !== expected.length || rows.some(({ entry_id }, index) => entry_id !== expected[index])) return false;
        await tx.query("delete from glossary_entry_passages where passage_id = $1", [passage.id]);
        await tx.query("delete from glossary_passages where id = $1", [passage.id]);
        return true;
      });
      return deleted ? send(response, 200, { ok: true }) :
        send(response, 409, { error: "The passage or its links changed. Review the updated record before deleting." });
    }
    if (request.method === "POST" && url.pathname === "/unused-passage") {
      const { passageId } = await readJson(request);
      try {
        const { affectedRows } = await db.query(`
          delete from glossary_passages p where p.id = $1 and not exists (
            select 1 from glossary_entry_passages ep where ep.passage_id = p.id
          )`, [passageId]);
        if (affectedRows) return send(response, 200, { ok: true });
        const { rows } = await db.query("select 1 from glossary_passages where id = $1", [passageId]);
        if (!rows.length) return send(response, 404, { error: "This passage no longer exists." });
      } catch (error) {
        if (error.code !== "23503") throw error;
      }
      return send(response, 409, { error: "This passage is still attached to an entry and cannot be deleted." });
    }
    if (request.method === "POST" && url.pathname === "/unused-reference") {
      const { id, citation_key, reference_html } = await readJson(request);
      try {
        const { affectedRows } = await db.query(
          "delete from glossary_bibliography where id = $1 and citation_key = $2 and reference_html = $3",
          [id, citation_key, reference_html]);
        return affectedRows ? send(response, 200, { ok: true })
          : send(response, 409, { error: "This reference changed or no longer exists. Reopen it before trying again." });
      } catch (error) {
        if (error.code !== "23503") throw error;
        return send(response, 409, { error: "This reference is still linked to an entry." });
      }
    }
    if (request.method === "GET" && url.pathname === "/bibliography") {
      const { rows } = await db.query("select * from glossary_bibliography order by citation_key, id");
      return send(response, 200, rows);
    }
    if (request.method === "POST" && url.pathname === "/bibliography-import") {
      const { source, token, keyOverrides = {}, decisions = {} } = await readJson(request);
      if (typeof source !== "string" || !source.trim() || source.length > 100_000) {
        return send(response, 400, { error: "Paste between 1 and 100,000 characters." });
      }
      if (!keyOverrides || typeof keyOverrides !== "object" || Array.isArray(keyOverrides) ||
          Object.entries(keyOverrides).some(([key, value]) => !/^[1-9]\d*$/.test(key) || typeof value !== "string" || value.length > 300)) {
        return send(response, 400, { error: "Invalid citation key edits." });
      }
      const result = await db.transaction(async (tx) => {
        const { rows } = await tx.query("select * from glossary_bibliography order by id");
        const plan = planBibliographyImport(source, rows, keyOverrides, decisions);
        const previewToken = createHash("sha256").update(JSON.stringify([source, Object.entries(keyOverrides).sort(), decisions, rows])).digest("hex");
        if (token === undefined) return { status: 200, data: { plan, token: previewToken } };
        if (token !== previewToken) {
          return { status: 409, data: { error: "The bibliography changed after preview. Preview the import again." } };
        }
        if (plan.some(({ status }) => status === "review")) {
          return { status: 409, data: { error: "Resolve or skip all flagged references before importing." } };
        }
        const { changes, result } = bibliographyImportChanges(plan, rows, importTimestampTag());
        for (const item of changes) {
          if (item.id === null) {
            await tx.query("insert into glossary_bibliography (citation_key, reference_html) values ($1, $2)", [item.citation_key, item.reference_html]);
          } else {
            await tx.query("update glossary_bibliography set reference_html = $2 where id = $1", [item.id, item.reference_html]);
          }
        }
        return { status: 200, data: result };
      });
      return send(response, result.status, result.data);
    }
    if (request.method === "PATCH" && url.pathname === "/passage") {
      const { id, quotation_html, translation_html, citation_html } = await readJson(request);
      const result = await db.query("update glossary_passages set quotation_html = $2, translation_html = $3, citation_html = $4 where id = $1", [id, quotation_html, translation_html, citation_html]);
      return send(response, result.affectedRows ? 200 : 404, { ok: !!result.affectedRows });
    }
    if (request.method === "POST" && url.pathname === "/passage") {
      const { entryId, quotation_html, translation_html, citation_html, ordinal } = await readJson(request);
      await db.query(`
        with passage as (
          insert into glossary_passages (quotation_html, translation_html, citation_html)
          values ($2, $3, $4) returning id
        ), position as (
          select coalesce($5::int, max(ordinal) + 1, 1) as ordinal from glossary_entry_passages where entry_id = $1
        )
        insert into glossary_entry_passages select $1, position.ordinal, passage.id from position, passage
      `, [entryId, quotation_html, translation_html, citation_html, ordinal ?? null]);
      return send(response, 200, { ok: true });
    }
    if (request.method === "POST" && url.pathname === "/attach") {
      const { entryId, passageId, ordinal } = await readJson(request);
      await db.query(`
        insert into glossary_entry_passages (entry_id, ordinal, passage_id)
        select $1::uuid, coalesce($3::int, max(ordinal) + 1, 1), $2::uuid
        from glossary_entry_passages where entry_id = $1
        having not coalesce(bool_or(passage_id = $2), false)`, [entryId, passageId, ordinal ?? null]);
      return send(response, 200, { ok: true });
    }
    if (request.method === "POST" && url.pathname === "/detach") {
      const { entryId, passageId, ordinal } = await readJson(request);
      await db.query("delete from glossary_entry_passages where entry_id = $1 and passage_id = $2 and ordinal = $3",
        [entryId, passageId, ordinal]);
      return send(response, 200, { ok: true });
    }
    if (request.method === "POST" && url.pathname === "/renumber-passages") {
      const { entryId, expected } = await readJson(request);
      const updated = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          "select passage_id as id, ordinal from glossary_entry_passages where entry_id = $1 order by ordinal", [entryId]);
        if (rows.length !== expected.length ||
            rows.some((row, index) => row.id !== expected[index].id || row.ordinal !== expected[index].ordinal)) return false;
        for (const [index, row] of rows.entries()) {
          if (row.ordinal !== index + 1) {
            await tx.query("update glossary_entry_passages set ordinal = $3 where entry_id = $1 and ordinal = $2",
              [entryId, row.ordinal, index + 1]);
          }
        }
        return true;
      });
      return updated ? send(response, 200, { ok: true })
        : send(response, 409, { error: "Passages changed. Reload the entry to review the latest numbering." });
    }
    if (request.method === "POST" && url.pathname === "/bibliography") {
      const { id, citation_key, reference_html } = await readJson(request);
      const { rows: [record] } = await db.query(`
        insert into glossary_bibliography (id, citation_key, reference_html)
        values (coalesce($1::uuid, gen_random_uuid()), $2, $3)
        on conflict (id) do update set citation_key = excluded.citation_key, reference_html = excluded.reference_html
        returning *`, [id || null, citation_key, reference_html]);
      return send(response, 200, record);
    }
    if (request.method === "POST" && url.pathname === "/reference-link") {
      const { entryId, referenceId } = await readJson(request);
      await db.query("insert into glossary_entry_references values ($1, $2) on conflict do nothing", [entryId, referenceId]);
      return send(response, 200, { ok: true });
    }
    if (request.method === "POST" && url.pathname === "/reference-unlink") {
      const { entryId, referenceId } = await readJson(request);
      await db.query("delete from glossary_entry_references where entry_id = $1 and reference_id = $2", [entryId, referenceId]);
      return send(response, 200, { ok: true });
    }
    send(response, 404, { error: "Unknown pilot endpoint." });
  } catch (error) {
    if (error.code === "23505" && request.method === "POST" && ["/attach", "/passage"].includes(url.pathname)) {
      return send(response, 409, { error: "That passage number is already in use." });
    }
    console.error(error);
    send(response, 400, { error: "The pilot database could not complete that request." });
  }
}).listen(Number(process.env.GLOSSARY_RESEARCH_PILOT_PORT ?? 3147), "127.0.0.1", () => {
  console.log("Disposable glossary pilot ready on 127.0.0.1:" + server.address().port);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => server.close(() => {
    db.close().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  }));
}
