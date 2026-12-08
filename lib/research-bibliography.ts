export type BibliographyRecord = { citationKey: string; text: string };

function parseKey(key: string) {
  const value = key.normalize("NFC").trim().replace(/^\*+|\*+$/g, "").trim().replace(/\s+/g, " ");
  const match = value.match(/^(.+?)\s*\((\d{4}[a-z]?)\)$/i);
  return match ? { name: match[1].trim(), year: match[2].toLowerCase() }
    : value ? { name: value, year: null } : null;
}

export function resolveBibliography(
  records: BibliographyRecord[],
  manual: number[],
  citationSources: string[]
): number[] {
  const text = citationSources.join("\n").normalize("NFC").replace(/\*/g, "");
  const keys = records.map(({ citationKey }) => parseKey(citationKey));
  return records.flatMap((record, id) => {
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
