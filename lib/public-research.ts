import { JSDOM } from "jsdom";
import { renderViewBodyHtml } from "@/lib/body";
import { stripHtmlTags } from "@/lib/heading";
import { splitPassageCitation } from "@/lib/passage-citation.mjs";
import { resolveBibliography } from "@/lib/research-bibliography";
import type { EntryResearch } from "@/lib/research-types";

export function publicEntryResearch(data: EntryResearch, body: string): EntryResearch {
  const { window } = new JSDOM();
  try {
    const passages = data.passages.flatMap((passage) => {
      const quotation = renderViewBodyHtml(passage.quotation_html);
      if (!stripHtmlTags(quotation).trim()) return [];
      const citation = renderViewBodyHtml(passage.citation_html);
      const { quotationHtml, citationHtml } = stripHtmlTags(citation).trim()
        ? { quotationHtml: quotation, citationHtml: citation }
        : splitPassageCitation(quotation, window.document);
      return [{
        id: passage.id,
        ordinal: passage.ordinal,
        quotation_html: quotationHtml,
        translation_html: renderViewBodyHtml(passage.translation_html),
        citation_html: citationHtml
      }];
    });
    const references = data.bibliography
      .map((record) => ({ ...record, reference_html: renderViewBodyHtml(record.reference_html) }))
      .filter(({ reference_html }) => stripHtmlTags(reference_html).trim());
    const indices = resolveBibliography(
      references.map((record) => ({ citationKey: record.citation_key, text: stripHtmlTags(record.reference_html) })),
      references.flatMap(({ id }, index) => data.manualReferences.includes(id) ? [index] : []),
      [renderViewBodyHtml(body), ...passages.map(({ citation_html }) => citation_html)].map(stripHtmlTags)
    );
    const bibliography = indices.map((index) => references[index]);
    return { passages, bibliography, manualReferences: bibliography.map(({ id }) => id) };
  } finally {
    window.close();
  }
}
