import { z } from "zod";
import { getUserRole } from "@/lib/auth";
import { exportBibliographyToRtf } from "@/lib/export";
import { getBibliographyForExport, researchEnabled } from "@/lib/research-store";

const selection = z.object({
  ids: z.array(z.string().uuid()).min(1).max(5000),
  stripTags: z.boolean().default(true)
});

export async function POST(request: Request) {
  if ((await getUserRole()) !== "editor") return new Response("Forbidden", { status: 403 });
  if (!researchEnabled()) return new Response(null, { status: 404 });
  const input = selection.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response("Select bibliography records to export.", { status: 400 });
  const ids = [...new Set(input.data.ids)];
  try {
    const references = await getBibliographyForExport(ids);
    if (references.length !== ids.length) {
      return new Response("A selected reference no longer exists. Refresh the list and select again.", { status: 409 });
    }
    return new Response(exportBibliographyToRtf(references, { stripTags: input.data.stripTags }), {
      headers: {
        "Content-Type": "application/rtf",
        "Content-Disposition": 'attachment; filename="bibliography-current-selection.rtf"',
        "Cache-Control": "private, no-store"
      }
    });
  } catch {
    return new Response("Could not export the bibliography. Please try again.", { status: 503 });
  }
}
