import { env } from "@/lib/env";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { bibliographyImportChanges, planBibliographyImport, type BibliographyImportDecisions } from "@/lib/bibliography-import.mjs";
import { importTimestampTag } from "@/lib/import-timestamp.mjs";
import { editResearchTag } from "@/lib/research-tag-edit";
import { getSupabaseAdmin } from "@/lib/supabase-server";
import type { AttachedPassage, EntryResearch, ResearchLibraryData, ResearchPassage, ResearchReference } from "@/lib/research-types";
import type { GlossaryEntry } from "@/lib/types";

export const localPilot = () => process.env.NODE_ENV === "development" &&
  process.env.GLOSSARY_RESEARCH_LOCAL_PILOT === "true" && !env.supabaseUrl;
const pilotOrigin = () => "http://127.0.0.1:" + (Number(process.env.GLOSSARY_RESEARCH_PILOT_PORT) || 3147);

export function researchEnabled(): boolean {
  return localPilot() || Boolean(env.supabaseUrl && env.supabaseSecretKey &&
    process.env.GLOSSARY_RESEARCH_STAGING_URL === env.supabaseUrl);
}

export function passageNumberingEnabled(): boolean {
  return localPilot() || (researchEnabled() && process.env.GLOSSARY_PASSAGE_NUMBERING === "true");
}

export function sharedPassageDeletionEnabled(): boolean {
  return localPilot() || (researchEnabled() && process.env.GLOSSARY_SHARED_PASSAGE_DELETION === "true");
}

export async function importResearchBibliography(
  source: string, token?: string, keyOverrides: Record<string, string> = {}, decisions: BibliographyImportDecisions = {}
): Promise<Response> {
  if (!source.trim()) return Response.json({ error: "Paste at least one reference." }, { status: 400 });
  if (localPilot()) {
    return fetch(pilotOrigin() + "/bibliography-import", {
      method: "POST",
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify({ source, token, keyOverrides, decisions })
    });
  }
  const db = getSupabaseAdmin();
  const catalogue = await getBibliographyCatalogue();
  const previewToken = createHash("sha256")
    .update(JSON.stringify([source, Object.entries(keyOverrides).sort(), decisions, catalogue])).digest("hex");
  const conflict = () => Response.json({ error: "The bibliography changed after preview. Preview the import again." }, { status: 409 });
  if (token !== undefined && token !== previewToken) return conflict();
  const plan = planBibliographyImport(source, catalogue, keyOverrides, decisions);
  if (token === undefined) return Response.json({ plan, token: previewToken });
  if (plan.some(({ status }) => status === "review")) {
    return Response.json({ error: "Resolve or skip all flagged references before importing." }, { status: 409 });
  }
  const { changes, result } = bibliographyImportChanges(plan, catalogue, importTimestampTag());
  const { data, error } = await db.rpc("apply_glossary_bibliography_import", {
    expected_catalogue: catalogue, changes
  });
  if (error) throw new Error(error.message);
  return data === null ? conflict() : Response.json(result);
}

export async function migratedPassageCount(entryId: string): Promise<number | undefined> {
  if (!localPilot()) return undefined;
  try {
    const manifest = JSON.parse(await readFile("data/research-migrated.json", "utf8")) as Record<string, number>;
    return manifest[entryId];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

async function pilot<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(pilotOrigin() + path, {
    method,
    cache: "no-store",
    headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (response.status === 409 && (path === "/passage" || path === "/attach")) throw new Error("Passage number already in use.");
  if (!response.ok) throw new Error("Local pilot request failed.");
  return response.json() as Promise<T>;
}

function checked<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error || result.data === null) throw new Error(result.error?.message ?? "Research record not found.");
  return result.data;
}

async function getBibliographyCatalogue(): Promise<ResearchReference[]> {
  const db = getSupabaseAdmin();
  const catalogue: ResearchReference[] = [];
  const pageSize = 250;
  for (let start = 0; ; start += pageSize) {
    const page = checked(await db.from("glossary_bibliography").select("id, citation_key, reference_html")
      .order("id").range(start, start + pageSize - 1));
    catalogue.push(...page);
    if (page.length < pageSize) return catalogue;
  }
}

export async function getBibliographyForExport(ids: string[]): Promise<ResearchReference[]> {
  if (!ids.length) return [];
  if (localPilot()) {
    const selected = new Set(ids);
    return (await pilot<ResearchReference[]>("/bibliography")).filter(({ id }) => selected.has(id));
  }
  const db = getSupabaseAdmin();
  const references: ResearchReference[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    references.push(...checked(await db.from("glossary_bibliography").select("id, citation_key, reference_html")
      .in("id", ids.slice(start, start + 100))));
  }
  return references;
}

export async function getEntryResearch(id: string): Promise<EntryResearch> {
  if (localPilot()) {
    const [entry, bibliography] = await Promise.all([
      pilot<{ passages: AttachedPassage[]; manualReferences: string[] }>("/entry?id=" + id + "&allowEmpty=1"),
      pilot<ResearchReference[]>("/bibliography")
    ]);
    return { passages: entry.passages, bibliography, manualReferences: entry.manualReferences };
  }
  const db = getSupabaseAdmin();
  const [passages, bibliography, links] = await Promise.all([
    db.from("glossary_entry_passages").select("ordinal, glossary_passages(*)").eq("entry_id", id).order("ordinal"),
    getBibliographyCatalogue(),
    db.from("glossary_entry_references").select("reference_id").eq("entry_id", id)
  ]);
  const rows = checked(passages) as unknown as { ordinal: number; glossary_passages: ResearchPassage }[];
  return {
    passages: rows.map(({ ordinal, glossary_passages }) => ({ ...glossary_passages, ordinal })),
    bibliography: bibliography.sort((a, b) => a.citation_key.localeCompare(b.citation_key)),
    manualReferences: checked(links).map(({ reference_id }) => reference_id)
  };
}

export async function registerPilotResearchEntry(entry: GlossaryEntry): Promise<void> {
  await pilot("/register-entry", "POST", {
    id: entry.id,
    headword_pinyin: entry.headword_pinyin,
    headword_characters: entry.headword_characters,
    sort_key: entry.sort_key,
    heading_rich_text: entry.heading_rich_text,
    body_rich_text: entry.body_rich_text
  });
}

export async function getPassageCatalogue(): Promise<ResearchPassage[]> {
  if (localPilot()) return pilot("/passages");
  const catalogue: ResearchPassage[] = [];
  const pageSize = 250;
  for (let start = 0; ; start += pageSize) {
    const page = checked(await getSupabaseAdmin().from("glossary_passages")
      .select("id, quotation_html, translation_html, citation_html").order("id")
      .range(start, start + pageSize - 1));
    catalogue.push(...page);
    if (page.length < pageSize) return catalogue;
  }
}

async function collectPages<T>(pageAt: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  const size = 250;
  for (let start = 0; ; start += size) {
    const page = checked(await pageAt(start, start + size - 1));
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

export async function getResearchLibrary(): Promise<Omit<ResearchLibraryData, "entries">> {
  if (localPilot()) return pilot("/library");
  const db = getSupabaseAdmin();
  const [passages, bibliography, passageLinks, referenceLinks] = await Promise.all([
    getPassageCatalogue(),
    getBibliographyCatalogue(),
    collectPages((start, end) => db.from("glossary_entry_passages").select("entry_id, passage_id")
      .order("entry_id").order("ordinal").range(start, end)),
    collectPages((start, end) => db.from("glossary_entry_references").select("entry_id, reference_id")
      .order("entry_id").order("reference_id").range(start, end))
  ]);
  return { passages, bibliography, passageLinks, referenceLinks };
}

export async function getResearchCitationBodies() {
  const db = getSupabaseAdmin();
  return (await collectPages((start, end) => db.from("glossary_entries").select("id, body_rich_text")
    .order("id").range(start, end))).map(({ id, body_rich_text }) => ({ id, body: body_rich_text }));
}

export async function updateResearchTags(
  kind: "passages" | "bibliography", ids: string[], operation: "add" | "remove", tag: string
): Promise<Response> {
  const library = await getResearchLibrary();
  const selection = new Set(ids);
  const records = library[kind].filter(({ id }) => selection.has(id));
  const conflict = () => Response.json({ error: "A selected record changed or was deleted. Refresh and try again." }, { status: 409 });
  if (records.length !== selection.size) return conflict();
  const changes = records.flatMap((original) => {
    const replacement = editResearchTag(original, operation, tag);
    return JSON.stringify(original) === JSON.stringify(replacement) ? [] : [{ id: original.id, original, replacement }];
  });
  if (changes.length === 0) return Response.json({ updated: 0 });
  if (localPilot()) {
    return fetch(pilotOrigin() + "/research-tags", {
      method: "POST", headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify({ kind, changes })
    });
  }
  const { error } = await getSupabaseAdmin().rpc("edit_glossary_research_tags", { record_kind: kind, changes });
  if (error?.code === "40001") return conflict();
  if (error) throw new Error(error.message);
  return Response.json({ updated: changes.length });
}

export async function deleteUnusedReference(reference: ResearchReference): Promise<Response> {
  if (localPilot()) {
    return fetch(pilotOrigin() + "/unused-reference", {
      method: "POST",
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify(reference)
    });
  }
  const { data, error } = await getSupabaseAdmin().from("glossary_bibliography").delete()
    .eq("id", reference.id).eq("citation_key", reference.citation_key)
    .eq("reference_html", reference.reference_html).select("id").maybeSingle();
  if (error?.code === "23503") return Response.json({ error: "This reference is still linked to an entry." }, { status: 409 });
  if (error) return Response.json({ error: "Could not delete the reference." }, { status: 503 });
  if (!data) return Response.json({ error: "This reference changed or no longer exists. Reopen it before trying again." }, { status: 409 });
  return Response.json({ ok: true });
}

export async function deleteSharedPassage(passage: ResearchPassage, expectedLinks: string[]) {
  if (!localPilot()) {
    const { data, error } = await getSupabaseAdmin().rpc("delete_shared_glossary_passage", {
      target_passage: passage, expected_links: expectedLinks
    });
    if (error) return Response.json({ error: "Could not delete the shared passage." }, { status: 503 });
    return data ? Response.json({ ok: true }) : Response.json({
      error: "The passage or its links changed. Review the updated record before deleting."
    }, { status: 409 });
  }
  return fetch(pilotOrigin() + "/shared-passage-delete", {
    method: "POST",
    headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
    body: JSON.stringify({ passage, expectedLinks })
  });
}

export async function deleteUnusedPassage(passageId: string): Promise<Response> {
  if (localPilot()) {
    return fetch(pilotOrigin() + "/unused-passage", {
      method: "POST",
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify({ passageId })
    });
  }
  // The non-cascading foreign key protects against both existing and concurrent links.
  const { data, error } = await getSupabaseAdmin().from("glossary_passages").delete()
    .eq("id", passageId).select("id").maybeSingle();
  if (error?.code === "23503") {
    return Response.json({ error: "This passage is still attached to an entry and cannot be deleted." }, { status: 409 });
  }
  if (error) return Response.json({ error: "Could not delete the passage." }, { status: 503 });
  if (!data) return Response.json({ error: "This passage no longer exists." }, { status: 404 });
  return Response.json({ ok: true });
}

export async function getPassagesForExport(ids: string[]): Promise<Map<string, AttachedPassage[]>> {
  const result = new Map<string, AttachedPassage[]>();
  function add(id: string, passage: AttachedPassage) {
    if (!result.has(id)) result.set(id, []);
    result.get(id)!.push(passage);
  }
  for (let start = 0; start < ids.length; start += 100) {
    const entryIds = ids.slice(start, start + 100);
    if (localPilot()) {
      const rows = await pilot<(AttachedPassage & { entry_id: string })[]>("/export-passages", "POST", { ids: entryIds });
      rows.forEach(({ entry_id, ...passage }) => add(entry_id, passage));
      continue;
    }
    const pageSize = 250;
    for (let offset = 0; ; offset += pageSize) {
      const rows = checked(await getSupabaseAdmin().from("glossary_entry_passages")
        .select("entry_id, ordinal, glossary_passages(id, quotation_html, translation_html, citation_html)")
        .in("entry_id", entryIds).order("entry_id").order("ordinal")
        .range(offset, offset + pageSize - 1)) as unknown as {
          entry_id: string; ordinal: number; glossary_passages: ResearchPassage;
        }[];
      rows.forEach(({ entry_id, ordinal, glossary_passages }) => add(entry_id, { ...glossary_passages, ordinal }));
      if (rows.length < pageSize) break;
    }
  }
  return result;
}

export async function saveLibraryPassage(passage: ResearchPassage): Promise<void> {
  if (passage.id) return saveResearchPassage("", passage);
  const { quotation_html, translation_html, citation_html } = passage;
  const fields = { quotation_html, translation_html, citation_html };
  if (localPilot()) {
    await pilot("/passages", "POST", fields);
  } else {
    checked(await getSupabaseAdmin().from("glossary_passages").insert(fields).select("id").single());
  }
}

export async function saveResearchPassage(id: string, passage: ResearchPassage, ordinal?: number): Promise<void> {
  if (localPilot()) {
    await pilot("/passage", passage.id ? "PATCH" : "POST", { ...passage, entryId: id, ordinal });
    return;
  }
  const db = getSupabaseAdmin();
  const { id: passageId, ...fields } = passage;
  if (passageId) {
    checked(await db.from("glossary_passages").update(fields).eq("id", passageId).select("id").single());
  } else {
    const { error } = await db.rpc("create_glossary_attestation", {
      target_entry: id, ...fields, ...(passageNumberingEnabled() ? { target_ordinal: ordinal ?? null } : {})
    });
    if (error) throw new Error(error.code === "23505" ? "Passage number already in use." : error.message);
  }
}

export async function attachResearchPassage(entryId: string, passageId: string, ordinal?: number): Promise<void> {
  if (localPilot()) {
    await pilot("/attach", "POST", { entryId, passageId, ordinal });
    return;
  }
  const { error } = await getSupabaseAdmin().rpc("attach_glossary_attestation", {
    target_entry: entryId, target_passage: passageId,
    ...(passageNumberingEnabled() ? { target_ordinal: ordinal ?? null } : {})
  });
  if (error) throw new Error(error.code === "23505" ? "Passage number already in use." : error.message);
}

export async function detachResearchPassage(entryId: string, passageId: string, ordinal: number): Promise<void> {
  if (localPilot()) {
    await pilot("/detach", "POST", { entryId, passageId, ordinal });
    return;
  }
  if (passageNumberingEnabled()) {
    const { error } = await getSupabaseAdmin().rpc("detach_glossary_attestation", {
      target_entry: entryId, target_passage: passageId, target_ordinal: ordinal
    });
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await getSupabaseAdmin().from("glossary_entry_passages").delete()
    .eq("entry_id", entryId).eq("ordinal", ordinal).eq("passage_id", passageId);
  if (error) throw new Error(error.message);
}

export async function renumberResearchPassages(entryId: string, expected: { id: string; ordinal: number }[]) {
  if (!localPilot()) {
    const { data, error } = await getSupabaseAdmin().rpc("renumber_glossary_attestations", { target_entry: entryId, expected });
    if (error) throw new Error(error.message);
    return data ? Response.json({ ok: true })
      : Response.json({ error: "Passages changed. Reload the entry to review the latest numbering." }, { status: 409 });
  }
  return fetch(pilotOrigin() + "/renumber-passages", {
    method: "POST",
    headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
    body: JSON.stringify({ entryId, expected })
  });
}

export async function saveResearchReference(reference: ResearchReference): Promise<void> {
  if (localPilot()) {
    await pilot("/bibliography", "POST", reference);
    return;
  }
  const { id, ...fields } = reference;
  const table = getSupabaseAdmin().from("glossary_bibliography");
  checked(await (id ? table.update(fields).eq("id", id) : table.insert(fields)).select("id").single());
}

export async function linkResearchReference(entryId: string, referenceId: string): Promise<void> {
  if (localPilot()) {
    await pilot("/reference-link", "POST", { entryId, referenceId });
    return;
  }
  const { error } = await getSupabaseAdmin().from("glossary_entry_references").upsert(
    { entry_id: entryId, reference_id: referenceId }, { ignoreDuplicates: true }
  );
  if (error) throw new Error(error.message);
}

export async function unlinkResearchReference(entryId: string, referenceId: string): Promise<void> {
  if (localPilot()) {
    await pilot("/reference-unlink", "POST", { entryId, referenceId });
    return;
  }
  const { error } = await getSupabaseAdmin().from("glossary_entry_references").delete()
    .eq("entry_id", entryId).eq("reference_id", referenceId);
  if (error) throw new Error(error.message);
}
