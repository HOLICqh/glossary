import { stripHtmlTags } from "@/lib/heading";
import { researchReadingHtml } from "@/lib/research-tags";
import type { ResearchReference } from "@/lib/research-types";

export type BibliographyRecord = { citationKey: string; text: string };

const bibliographyOrder = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true, numeric: true });

export function sortBibliography(references: ResearchReference[]): ResearchReference[] {
  return references
    .map((reference) => ({
      reference,
      key: reference.citation_key.trim().replace(/^\*+|\*+$/g, "").trim() || stripHtmlTags(researchReadingHtml(reference.reference_html))
    }))
    .sort((a, b) => bibliographyOrder.compare(a.key, b.key) || a.reference.id.localeCompare(b.reference.id))
    .map(({ reference }) => reference);
}

function parseKey(key: string) {
  const value = key.normalize("NFC").trim().replace(/^\*+|\*+$/g, "").trim().replace(/\s+/g, " ");
  const match = value.match(/^(.+?)\s*\((\d{4}[a-z]?)\)$/i);
  return match ? { name: match[1].trim(), year: match[2].toLowerCase() }
    : value ? { name: value, year: null } : null;
}

export function resolveBibliography(
  records: BibliographyRecord[],
  manual: number[],
  citationSources: string[],
  onlyIndex?: number
): number[] {
  const text = citationSources.join("\n").normalize("NFC").replace(/\*/g, "");
  const keys = records.map(({ citationKey }) => parseKey(citationKey));
  return records.flatMap((record, id) => {
    if (onlyIndex !== undefined && onlyIndex !== id) return [];
    if (manual.includes(id)) return [id];

    const key = keys[id];
    if (!key || keys.some((other, index) =>
      index !== id && other?.name.toLowerCase() === key.name.toLowerCase() && other.year === key.year
    )) return [];

    const fullName = record.text.normalize("NFC").trim().match(/^([\p{Script=Latin}\p{M}]+(?:\s+[\p{Script=Latin}\p{M}]+)+)\s+\p{Script=Han}/u)?.[1];
    const names = key.year && fullName?.toLowerCase().startsWith(key.name.toLowerCase() + " ")
      ? [key.name, fullName]
      : [key.name];
    const locator = key.year
      ? "\\s*\\(\\s*" + key.year + "\\s*(?:[:：][^)]*)?\\)"
      : "[^\\S\\r\\n]*[:：][^\\S\\r\\n]*\\p{Nd}";
    const matches = names.some((name) => {
      const author = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const citation = new RegExp("(?<![\\p{L}\\p{M}\\p{N}])" + author + locator, "iu");
      return citation.test(text);
    });
    return matches ? [id] : [];
  });
}
