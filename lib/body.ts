import type { GlossaryEntry } from "@/lib/types";
import { splitEditorialNote } from "@/lib/editorial-note.mjs";

export { splitEditorialNote };

const tagPattern = /#[\p{L}\p{N}_-]+/gu;

export function omitEditorialNote(entry: GlossaryEntry): GlossaryEntry {
  return {
    ...entry,
    body_rich_text: splitEditorialNote(entry.body_rich_text).body,
    plain_text_search_cache: ""
  };
}

export function extractTagsFromHtml(html: string): string[] {
  return Array.from(splitEditorialNote(html).body.matchAll(tagPattern), (match) => match[0].toLocaleLowerCase());
}

export function stripHashtagsFromHtml(html: string): string {
  return html
    .replace(tagPattern, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?)}\]》〉」』，。：；？！])/gu, "$1")
    .replace(/>[\t\r\n]+</g, "><");
}

export function stripLinksFromHtml(html: string): string {
  return html.replace(/<a\b[^>]*>/gi, "").replace(/<\/a>/gi, "");
}

export function containsPlaceholderTag(html: string): boolean {
  return /#placeholder(?=\s|<|$|[,.!?:;)}\]》〉」』，。：；？！])/iu.test(splitEditorialNote(html).body);
}

export function renderViewBodyHtml(html: string): string {
  return containsPlaceholderTag(html) ? "" : stripHashtagsFromHtml(splitEditorialNote(html).body);
}
