import { stripHtmlTags } from "@/lib/heading";
import { splitCitationKeys } from "@/lib/citation-keys.mjs";
import { researchReadingHtml } from "@/lib/research-tags";
import type { ResearchLibraryData, ResearchReference } from "@/lib/research-types";

export type BibliographyRecord = { citationKey: string; text: string };

export function bibliographyUsage(
  data: Omit<ResearchLibraryData, "entries">, entries: { id: string; body: string }[], referenceId: string
): Set<string> {
  const uses = new Set(data.referenceLinks.filter((link) => link.reference_id === referenceId).map(({ entry_id }) => entry_id));
  const index = data.bibliography.findIndex(({ id }) => id === referenceId);
  if (index < 0) return uses;
  const text = (html: string) => stripHtmlTags(researchReadingHtml(html));
  const records = data.bibliography.map((item) => ({ citationKey: item.citation_key, text: text(item.reference_html) }));
  const citations = new Map(data.passages.map((item) => [item.id, text(item.citation_html) || text(item.quotation_html)]));
  const locations = new Map<string, string[]>();
  for (const { entry_id, passage_id } of data.passageLinks) {
    const citation = citations.get(passage_id);
    if (citation) locations.set(entry_id, [...(locations.get(entry_id) ?? []), citation]);
  }
  for (const { id, body } of entries) {
    if (!uses.has(id) && resolveBibliography(records, [], [text(body), ...(locations.get(id) ?? [])], index).length) uses.add(id);
  }
  return uses;
}

const bibliographyOrder = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true, numeric: true });

export function sortBibliography(references: ResearchReference[]): ResearchReference[] {
  return references
    .map((reference) => {
      const key = splitCitationKeys(reference.citation_key)[0] || stripHtmlTags(researchReadingHtml(reference.reference_html));
      const suffix = /(?: \[(\d+)\])?%$/.exec(key);
      const provisional = suffix ? Number(suffix[1] ?? 1) : Number(key.startsWith("%"));
      const base = suffix ? key.slice(0, suffix.index) : key.replace(/^%/, "");
      return { reference, base, provisional };
    })
    .sort((a, b) => bibliographyOrder.compare(a.base, b.base) || a.provisional - b.provisional ||
      a.reference.id.localeCompare(b.reference.id))
    .map(({ reference }) => reference);
}

function parseKey(key: string) {
  const match = key.match(/^(.+?)\s*\((\d{4}[a-z]?)\)$/i);
  return match ? { name: match[1].trim(), year: match[2].toLowerCase() }
    : { name: key, year: null };
}

export function resolveBibliography(
  records: BibliographyRecord[],
  manual: number[],
  citationSources: string[],
  onlyIndex?: number
): number[] {
  const text = citationSources.join("\n").normalize("NFC").replace(/\*/g, "");
  const keys = records.map(({ citationKey }) => splitCitationKeys(citationKey).map(parseKey));
  return records.flatMap((record, id) => {
    if (onlyIndex !== undefined && onlyIndex !== id) return [];
    if (manual.includes(id)) return [id];

    const fullName = record.text.normalize("NFC").trim().match(/^([\p{Script=Latin}\p{M}]+(?:\s+[\p{Script=Latin}\p{M}]+)+)\s+\p{Script=Han}/u)?.[1];
    const matched = keys[id].some((key) => {
      if (keys.some((other, index) => index !== id && other.some((candidate) =>
        candidate.name.toLowerCase() === key.name.toLowerCase() && candidate.year === key.year
      ))) return false;
      const names = key.year && fullName?.toLowerCase().startsWith(key.name.toLowerCase() + " ")
        ? [key.name, fullName]
        : [key.name];
      const locator = key.year
        ? "\\s*\\(\\s*" + key.year + "\\s*(?:[:：][^)]*)?\\)"
        : "[^\\S\\r\\n]*[:：][^\\S\\r\\n]*\\p{Nd}";
      return names.some((name) => {
        const author = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
        const citation = new RegExp("(?<![\\p{L}\\p{M}\\p{N}])" + author + locator, "iu");
        return citation.test(text);
      });
    });
    return matched ? [id] : [];
  });
}
