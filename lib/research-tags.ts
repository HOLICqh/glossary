import { extractTagsFromHtml, splitEditorialNote, stripHashtagsFromHtml } from "@/lib/body";
import { stripHtmlTags } from "@/lib/heading";
import { normalizeSearchText } from "@/lib/pinyin";
import type { ResearchPassage, ResearchReference } from "@/lib/research-types";

export function researchTagFields(record: ResearchPassage | ResearchReference): string[] {
  return "quotation_html" in record ? [record.quotation_html, record.translation_html, record.citation_html]
    : [record.reference_html];
}

export function researchTags(fields: string[]): string[] {
  return [...new Set(fields.flatMap((field) => extractTagsFromHtml(stripHtmlTags(splitEditorialNote(field).body))))];
}

export function researchReadingHtml(html: string): string {
  return stripHashtagsFromHtml(splitEditorialNote(html).body);
}

export function matchesResearchSearch(query: string, fields: string[]): boolean {
  const search = normalizeSearchText(query);
  const terms = search.split(" ");
  const filters = terms.filter((term) => /^-?#[\p{L}\p{N}\p{M}_-]+$/u.test(term));
  const phrase = terms.filter((term) => !filters.includes(term)).join(" ");
  if (filters.length) {
    const tags = new Set(researchTags(fields).map(normalizeSearchText));
    if (!filters.every((term) => term.startsWith("-") ? !tags.has(term.slice(1)) : tags.has(term))) return false;
  }
  return normalizeSearchText(stripHtmlTags(fields.join(" "))).includes(phrase);
}
