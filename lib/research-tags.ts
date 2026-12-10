import { extractTagsFromHtml, splitEditorialNote, stripHashtagsFromHtml } from "@/lib/body";
import { stripHtmlTags } from "@/lib/heading";
import { normalizeSearchText } from "@/lib/pinyin";

export function researchReadingHtml(html: string): string {
  return stripHashtagsFromHtml(splitEditorialNote(html).body);
}

export function matchesResearchSearch(query: string, fields: string[]): boolean {
  const search = normalizeSearchText(query);
  if (/^#[\p{L}\p{N}_-]+$/u.test(search)) {
    return fields.some((field) => extractTagsFromHtml(stripHtmlTags(field))
      .some((tag) => normalizeSearchText(tag) === search));
  }
  return normalizeSearchText(stripHtmlTags(fields.join(" "))).includes(search);
}
