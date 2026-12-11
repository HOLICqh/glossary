import { z } from "zod";
import { getUserRole } from "@/lib/auth";
import { containsPlaceholderTag } from "@/lib/body";
import { formatHeading, stripHtmlTags } from "@/lib/heading";
import { publicEntryResearch } from "@/lib/public-research";
import { getRepository } from "@/lib/repository";
import { bibliographyUsage } from "@/lib/research-bibliography";
import {
  attachResearchPassage, detachResearchPassage, getEntryResearch, getPassageCatalogue, linkResearchReference,
  deleteSharedPassage, deleteUnusedPassage, deleteUnusedReference, getResearchCitationBodies, getResearchLibrary, importResearchBibliography, localPilot,
  passageNumberingEnabled, registerPilotResearchEntry, renumberResearchPassages, researchEnabled, saveLibraryPassage,
  saveResearchPassage, saveResearchReference, sharedPassageDeletionEnabled, unlinkResearchReference, updateResearchTags
} from "@/lib/research-store";

const id = z.string().uuid();
const optionalId = z.union([id, z.literal("")]);
const html = z.string().max(100_000);
const passageNumber = z.number().int().min(1).max(2147483647).optional();
const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("passage"), entryId: id, ordinal: passageNumber, passage: z.object({
    id: optionalId, quotation_html: html.min(1), translation_html: html, citation_html: html
  }) }),
  z.object({ type: z.literal("attach"), entryId: id, passageId: id, ordinal: passageNumber }),
  z.object({ type: z.literal("detach"), entryId: id, passageId: id, ordinal: z.number().int().min(1).max(2147483647) }),
  z.object({ type: z.literal("renumber-passages"), entryId: id,
    expected: z.array(z.object({ id, ordinal: z.number().int().positive() })).min(1) }),
  z.object({ type: z.literal("library-passage"), passage: z.object({
    id: optionalId, quotation_html: html.min(1), translation_html: html, citation_html: html
  }) }),
  z.object({ type: z.literal("delete-unused-passage"), passageId: id }),
  z.object({ type: z.literal("delete-shared-passage"), passage: z.object({
    id, quotation_html: html, translation_html: html, citation_html: html
  }), expectedLinks: z.array(id).min(1).max(5000) }),
  z.object({
    type: z.literal("research-tags"), kind: z.enum(["passages", "bibliography"]),
    ids: z.array(id).min(1).max(5000), operation: z.enum(["add", "remove"]),
    tag: z.string().max(100).regex(/^#[\p{L}\p{N}\p{M}_-]+$/u).transform((tag) => tag.toLowerCase())
  }),
  z.object({ type: z.literal("delete-unused-reference"), reference: z.object({
    id, citation_key: z.string().max(300), reference_html: html
  }) }),
  z.object({ type: z.literal("reference"), reference: z.object({
    id: optionalId, citation_key: z.string().max(300), reference_html: html.min(1)
  }) }),
  z.object({ type: z.literal("reference-link"), entryId: id, referenceId: id }),
  z.object({ type: z.literal("reference-unlink"), entryId: id, referenceId: id }),
  z.object({
    type: z.literal("bibliography-import"), source: html.min(1), token: z.string().length(64).optional(),
    keyOverrides: z.record(z.string().regex(/^[1-9]\d*$/), z.string().max(300)).optional(),
    decisions: z.object({
      references: z.record(z.string().regex(/^[1-9]\d*$/), html).optional(),
      updates: z.record(z.string().regex(/^[1-9]\d*$/), z.string().regex(/^[\da-f]{64}$/)).optional(),
      keep: z.record(z.string().regex(/^[1-9]\d*$/), z.string().regex(/^[\da-f]{64}$/)).optional(),
      editions: z.record(z.string().regex(/^[1-9]\d*$/), z.string().regex(/^[\da-f]{64}$/)).optional(),
      skip: z.array(z.number().int().positive()).max(5000).optional()
    }).optional()
  })
]);

async function blocked() {
  if (!researchEnabled()) return new Response(null, { status: 404 });
  if ((await getUserRole()) !== "editor") return new Response(null, { status: 403 });
  return null;
}

export async function GET(request: Request) {
  if (!researchEnabled()) return new Response(null, { status: 404 });
  const editor = (await getUserRole()) === "editor";
  const params = new URL(request.url).searchParams;
  if (params.get("library") === "1") {
    if (!editor) return new Response(null, { status: 403 });
    const [library, entries] = await Promise.all([getResearchLibrary(), getRepository().list()]);
    return Response.json({
      ...library, entries: entries.map((entry) => ({
        id: entry.id, heading: stripHtmlTags(formatHeading(entry)), body: entry.body_rich_text
      }))
    }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (params.get("catalogue") === "1") {
    return editor ? Response.json(await getPassageCatalogue()) : new Response(null, { status: 403 });
  }
  const entryId = id.safeParse(params.get("entry"));
  if (!entryId.success) return new Response(null, { status: 400 });
  if (editor) return Response.json(await getEntryResearch(entryId.data));
  const entry = await getRepository().getById(entryId.data);
  if (!entry || containsPlaceholderTag(entry.body_rich_text)) return new Response(null, { status: 404 });
  return Response.json(publicEntryResearch(await getEntryResearch(entry.id), entry.body_rich_text), {
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function POST(request: Request) {
  const denied = await blocked();
  if (denied) return denied;
  const input = action.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const data = input.data;
  if ((data.type === "attach" || data.type === "passage") && data.ordinal !== undefined &&
      (!passageNumberingEnabled() || (data.type === "passage" && data.passage.id))) return new Response(null, { status: 400 });
  if ((data.type === "attach" || data.type === "reference-link" || (data.type === "passage" && !data.passage.id)) && localPilot()) {
    const entry = await getRepository().getById(data.entryId);
    if (!entry) return new Response(null, { status: 404 });
    await registerPilotResearchEntry(entry);
  }
  if (data.type === "research-tags") {
    try {
      return await updateResearchTags(data.kind, data.ids, data.operation, data.tag);
    } catch {
      return Response.json({ error: "Could not update research tags." }, { status: 503 });
    }
  }
  if (data.type === "delete-unused-reference") {
    const [library, entries] = await Promise.all([
      getResearchLibrary(),
      localPilot() ? getRepository().list().then((rows) => rows.map((entry) => ({ id: entry.id, body: entry.body_rich_text })))
        : getResearchCitationBodies()
    ]);
    if (bibliographyUsage(library, entries, data.reference.id).size > 0) {
      return Response.json({ error: "This reference is still cited or linked by an entry." }, { status: 409 });
    }
    return deleteUnusedReference(data.reference);
  }
  if (data.type === "library-passage" || data.type === "delete-unused-passage") {
    if (data.type === "delete-unused-passage") return deleteUnusedPassage(data.passageId);
    await saveLibraryPassage(data.passage);
  }
  if (data.type === "delete-shared-passage") {
    if (!sharedPassageDeletionEnabled()) return new Response(null, { status: 404 });
    return deleteSharedPassage(data.passage, data.expectedLinks);
  }
  if (data.type === "bibliography-import") {
    try {
      return await importResearchBibliography(data.source, data.token, data.keyOverrides, data.decisions);
    } catch {
      return Response.json({ error: "Could not import bibliography. No batch was confirmed." }, { status: 503 });
    }
  }
  if (data.type === "passage" || data.type === "attach") {
    try {
      if (data.type === "passage") await saveResearchPassage(data.entryId, data.passage, data.ordinal);
      else await attachResearchPassage(data.entryId, data.passageId, data.ordinal);
    } catch (error) {
      if (error instanceof Error && error.message === "Passage number already in use.") {
        return Response.json({ error: "That passage number is already in use. Reload the entry and choose again." }, { status: 409 });
      }
      throw error;
    }
  }
  if (data.type === "detach") await detachResearchPassage(data.entryId, data.passageId, data.ordinal);
  if (data.type === "renumber-passages") {
    if (!passageNumberingEnabled()) return new Response(null, { status: 404 });
    return renumberResearchPassages(data.entryId, data.expected);
  }
  if (data.type === "reference") await saveResearchReference(data.reference);
  if (data.type === "reference-link") await linkResearchReference(data.entryId, data.referenceId);
  if (data.type === "reference-unlink") await unlinkResearchReference(data.entryId, data.referenceId);
  return Response.json({ ok: true });
}
