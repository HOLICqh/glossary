import { getUserRole } from "@/lib/auth";
import { parseHeadingInput, stripHtmlTags } from "@/lib/heading";
import { scoreHeading } from "@/lib/heading-search";
import { normalizeSearchText } from "@/lib/pinyin";
import { EntryRevisionConflict, getRepository } from "@/lib/repository";
import type { EntryInput } from "@/lib/types";

export async function GET(request: Request) {
  if ((await getUserRole()) !== "editor") return new Response(null, { status: 403 });
  const selection = new URL(request.url).searchParams.get("heading")?.trim() ?? "";
  if (!selection || selection.length > 500) return new Response(null, { status: 400 });
  const query = normalizeSearchText(selection);
  const options = (await getRepository().listHeadingOptions())
    .map((option) => ({ ...option, score: scoreHeading(option.heading, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  return Response.json(options, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  if ((await getUserRole()) !== "editor") {
    return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json()) as {
    id?: string;
    revision?: string;
    heading_html: string;
    heading_text: string;
    body_rich_text: string;
  };
  if (body.id && (typeof body.revision !== "string" || !Number.isFinite(Date.parse(body.revision)))) {
    return Response.json({ error: "Reload the entry before saving it.", code: "revision_conflict" }, { status: 409 });
  }

  const repo = getRepository();
  const duplicate = await repo.findByHeading(body.heading_text, body.id);
  if (duplicate) {
    return Response.json(
      {
        ok: false,
        error: "Another entry already uses that heading.",
        duplicateId: duplicate.id
      },
      { status: 409 }
    );
  }

  const headingParts = parseHeadingInput(body.heading_text || stripHtmlTags(body.heading_html));
  const existing = body.id ? await repo.getById(body.id) : null;
  const input: EntryInput = {
    id: body.id,
    ...headingParts,
    heading_rich_text: body.heading_html,
    sort_key: "",
    english_gloss_or_translation: existing?.english_gloss_or_translation ?? "",
    entry_type: existing?.entry_type ?? "text",
    body_rich_text: body.body_rich_text,
    status: existing?.status ?? "draft",
    tags: existing?.tags ?? [],
    related_entries: existing?.related_entries ?? [],
    created_by: existing?.created_by ?? "editor",
    updated_by: "editor"
  };

  try {
    const saved = await repo.upsert(input, body.id ? body.revision : undefined);
    return Response.json({ ok: true, entry: saved });
  } catch (error) {
    if (!(error instanceof EntryRevisionConflict)) throw error;
    return Response.json({ code: "revision_conflict" }, { status: 409 });
  }
}
