import { getUserRole } from "@/lib/auth";
import { stampImportedHtml, importTimestampTag } from "@/lib/import-timestamp.mjs";
import { parseHtmlImport, parseImportFile, parsePlainTextImport } from "@/lib/importer";
import { getRepository } from "@/lib/repository";
import { convertRtfToHtml, convertRtfToPlainText } from "@/lib/textutil";

export async function POST(request: Request) {
  if ((await getUserRole()) !== "editor") {
    return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json()) as {
    fileName: string;
    content: string;
    replaceDuplicates?: boolean;
  };

  let result;
  if (body.fileName.toLowerCase().endsWith(".rtf")) {
    try {
      result = parseHtmlImport(await convertRtfToHtml(body.content), "editor");
    } catch {
      result = parsePlainTextImport(await convertRtfToPlainText(body.content), "editor");
    }
  } else {
    result = parseImportFile(body.content, body.fileName, "editor");
  }
  const repo = getRepository();
  let duplicateCount = 0;
  let acceptedCount = 0;

  const importedIds: string[] = [];
  const tag = importTimestampTag();
  for (const entry of result.accepted) {
    const duplicate = await repo.findByHeading(entry.heading_rich_text);
    const body_rich_text = stampImportedHtml(entry.body_rich_text, tag);
    if (duplicate) {
      if (body.replaceDuplicates) {
        const replaced = await repo.upsert({
          ...entry,
          body_rich_text,
          id: duplicate.id,
          created_by: duplicate.created_by,
          updated_by: "editor"
        });
        importedIds.push(replaced.id);
        acceptedCount += 1;
        continue;
      }
      duplicateCount += 1;
      continue;
    }
    const created = await repo.upsert({
      ...entry,
      body_rich_text,
      id: undefined,
      created_by: "editor",
      updated_by: "editor"
    });
    importedIds.push(created.id);
    acceptedCount += 1;
  }

  return Response.json({
    ok: true,
    acceptedCount,
    duplicateCount,
    paragraphCount: result.paragraphCount,
    importedIds
  });
}
