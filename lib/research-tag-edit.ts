import { researchTagFields, researchTags } from "@/lib/research-tags";
import { normalizeEntryBodyTags } from "@/lib/tag-manager";
import type { ResearchPassage, ResearchReference } from "@/lib/research-types";

export function editResearchTag<T extends ResearchPassage | ResearchReference>(record: T, operation: "add" | "remove", tag: string): T {
  const has = (html: string) => researchTags([html]).includes(tag);
  if (operation === "add" && researchTags(researchTagFields(record)).includes(tag)) return record;
  const remove = (html: string) => has(html) ? normalizeEntryBodyTags(html, { removeTag: tag }).html : html;
  const add = (html: string) => normalizeEntryBodyTags(html, { addTag: tag }).html;
  if ("quotation_html" in record) {
    return operation === "add" ? { ...record, citation_html: add(record.citation_html) } : {
      ...record, quotation_html: remove(record.quotation_html), translation_html: remove(record.translation_html),
      citation_html: remove(record.citation_html)
    };
  }
  return { ...record, reference_html: operation === "add" ? add(record.reference_html) : remove(record.reference_html) };
}
