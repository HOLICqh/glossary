import { getUserRole } from "@/lib/auth";
import { exportEntriesToCurrentListRtf, exportEntriesToCurrentListText } from "@/lib/export";
import { getRepository } from "@/lib/repository";
import { getPassagesForExport, researchEnabled } from "@/lib/research-store";
import type { PassageExportOptions } from "@/lib/research-types";

export async function POST(request: Request) {
  if ((await getUserRole()) !== "editor") {
    return new Response("Forbidden", { status: 403 });
  }

  const body = (await request.json()) as {
    ids?: string[];
    format?: "rtf" | "txt";
    stripTags?: boolean;
    kaiHeadwords?: boolean;
    passages?: Partial<PassageExportOptions>;
  };
  const format = body.format ?? "rtf";

  const repo = getRepository();
  const allEntries = await repo.list();
  const entries = body.ids?.length ? allEntries.filter((entry) => body.ids?.includes(entry.id)) : allEntries;

  if (format === "txt") {
    return new Response(exportEntriesToCurrentListText(entries, { stripTags: body.stripTags }), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="glossary-current-list.txt"'
      }
    });
  }

  const include = {
    quotation: body.passages?.quotation === true,
    translation: body.passages?.translation === true,
    citation: body.passages?.citation === true
  };
  let research;
  if (researchEnabled() && Object.values(include).some(Boolean)) {
    try {
      research = { include, byEntry: await getPassagesForExport(entries.map(({ id }) => id)) };
    } catch {
      return new Response("Could not load passage details. Please retry the export.", { status: 503 });
    }
  }

  return new Response(exportEntriesToCurrentListRtf(entries, {
    stripTags: body.stripTags,
    kaiHeadwords: body.kaiHeadwords === true,
    research
  }), {
    headers: {
      "Content-Type": "application/rtf; charset=utf-8",
      "Content-Disposition": 'attachment; filename="glossary-current-list.rtf"'
    }
  });
}
