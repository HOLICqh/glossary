import { stripHtmlTags } from "@/lib/heading";
import { normalizeCompactSearchText, normalizeSearchText, tokens } from "@/lib/pinyin";

export function scoreHeading(heading: string, query: string): number {
  if (!query) return 0;
  const text = stripHtmlTags(heading);
  const normalized = normalizeSearchText(text);
  const compact = normalizeCompactSearchText(text);
  const compactQuery = normalizeCompactSearchText(query);
  if (normalized === query) return 50;
  if (normalized.startsWith(query)) return 30;
  if (normalized.includes(query)) return 20;
  if (compactQuery && compact === compactQuery) return 40;
  if (compactQuery && compact.includes(compactQuery)) return 24;
  const queryTokens = tokens(query);
  const matches = queryTokens.filter((token) => normalized.includes(token)).length;
  return matches ? 6 + matches * 4 + Math.round((matches / queryTokens.length) * 18) : 0;
}
